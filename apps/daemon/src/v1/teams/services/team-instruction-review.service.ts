import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable } from '@nestjs/common';

import type {
  AnalysedTeamRef,
  InstructionReviewScope,
  InstructionTextChange,
  MeasuredTeamItem,
  RecommendationChoices,
  RecommendationItem,
  RecommendationsTextChange,
  TeamTextReview,
  TextSize,
} from '../../agents/chat.types';
import { ItemDao } from '../../agents/dao/item.dao';
import { approxInstructionTokens } from '../../agents/utils/agent-instructions';
import { budgetedReads } from '../../agents/utils/before-deadline';
import { notEnglishInEdits } from '../../agents/utils/english-text';
import { readCard } from '../../agents/utils/recommendations-card';
import type { Team } from '../teams.types';
import {
  ANALYSIS_EDIT_COPY,
  cardEditsOf,
  carriesEdits,
  textEditsOf,
} from '../utils/card-edits';
import { editTeam } from '../utils/edit-team';
import { instructionAudit } from '../utils/instruction-audit';
import {
  unknownOverlayKeys,
  unknownOverlayKeysRefusal,
} from '../utils/overlay-change-keys';
import { readTeamSource } from '../utils/team-backup';
import { diffTeams } from '../utils/team-diff';
import { applyTeamEdits, type TeamEdit } from '../utils/team-edits';
import { parseTeamSnapshot } from '../utils/team-snapshot';
import {
  notEnglishFields,
  repeatsIn,
  teamTextFields,
} from '../utils/team-text-fields';
import { parseTeamYaml } from '../utils/team-yaml';
import { InstructionSizesService } from './instruction-sizes.service';
import { instructionSettingsOf } from './team-change.service';
import { TeamStoreService } from './team-store.service';

interface LibraryTeam {
  team: Team;
  hash: string;
}

/** The edits an item could write: its own, or one set per option. */
interface Variant {
  /** Null for the item's own edits. */
  option: string | null;
  edits: TeamEdit[];
}

function sizeOf(chars: number): TextSize {
  return { chars, approxTokens: approxInstructionTokens(chars) };
}

function teamTextChars(team: Team): number {
  return teamTextFields(team).reduce(
    (sum, field) => sum + field.text.length,
    0,
  );
}

function variantsOf(item: RecommendationItem): Variant[] {
  return item.options === undefined
    ? item.edits === undefined
      ? []
      : [{ option: null, edits: item.edits }]
    : item.options.map((option) => ({
        option: option.id,
        edits: option.edits,
      }));
}

function labelOf(item: RecommendationItem, variant: Variant): string {
  return variant.option === null
    ? item.id
    : `${item.id} option ${variant.option}`;
}

/**
 * A team's own instruction text as an analysis reviews it: served field by
 * field, its proposed edits tried on the library's copy before a card shows
 * them, and the size of what the user ticks measured on the edited team. It
 * writes nothing; `TeamChangeService` does.
 */
@Injectable()
export class TeamInstructionReviewService {
  constructor(
    private readonly em: EntityManager,
    private store: TeamStoreService,
    private itemDao: ItemDao,
    private sizes: InstructionSizesService,
  ) {
    this.store = budgetedReads(store);
    this.itemDao = budgetedReads(itemDao);
    this.sizes = budgetedReads(sizes);
  }

  /** view=instructions: the library's text, who receives each field and in what order, and what a machine can already see in it. */
  async read(
    slug: string,
    instructions: AnalysedTeamRef['instructions'],
    snapshot?: string | null,
  ): Promise<Record<string, unknown>> {
    const library = await this.library(slug);
    if (library === null) {
      return {
        error: 'TEAM_GONE',
        message: `the team '${slug}' is no longer in the library`,
      };
    }
    const { team, hash } = library;
    const fields = teamTextFields(team);
    const started = parseTeamSnapshot(snapshot ?? null);
    const settings = instructionSettingsOf(instructions);
    const effective = started.state === 'readable' ? started.team : null;
    const startedMembers = effective
      ? this.sizes.measure({ team: effective, ...settings }).members
      : [];
    return {
      instructionHealth: {
        library: instructionAudit(team, null),
        snapshot: effective ? instructionAudit(effective, instructions) : null,
        snapshotState: started.state,
      },
      slug,
      hash,
      scope: this.scopeOf(team),
      members: this.sizes
        .measure({ team, ...settings })
        .members.map((member) => ({
          memberId: member.memberId,
          snapshotChars:
            startedMembers.find((m) => m.memberId === member.memberId)
              ?.totalChars ?? null,
          totalChars: member.totalChars,
          approxTokens: member.approxTokens,
          receivesInOrder: member.parts.map((part) => ({
            part:
              part.blockId === undefined
                ? part.source
                : `instructionBlocks/${part.blockId}`,
            chars: part.chars,
          })),
        })),
      fields: fields.map(({ path, kind, title, readers, text }) => ({
        path,
        kind,
        title,
        readers,
        ...sizeOf(text.length),
      })),
      repeats: repeatsIn(fields),
      notEnglish: notEnglishFields(fields),
      texts: fields.map(({ path, text }) => ({ path, text })),
    };
  }

  /**
   * Every check of a card's team items that needs the team itself — their
   * quotes are in its text, their edits apply alone and together, leave a valid
   * team and write English — and what each would do to the text's size. Null
   * when the library no longer has the team.
   */
  async review(
    slug: string,
    items: readonly RecommendationItem[],
  ): Promise<TeamTextReview | null> {
    const library = await this.library(slug);
    if (library === null) {
      return null;
    }
    const { team, hash } = library;
    const problems: string[] = [];
    const measured = new Map<string, MeasuredTeamItem>();
    const before = this.memberSizes(team);
    const sound: RecommendationItem[] = [];
    for (const item of items) {
      if (item.target !== 'team') {
        problems.push(...misquotesIn(team, item));
        const unknown =
          item.target === 'overlay'
            ? unknownOverlayKeys(item.change ?? '')
            : [];
        if (unknown.length > 0) {
          problems.push(
            unknownOverlayKeysRefusal(`${item.id}: \`change\``, unknown),
          );
        }
        continue;
      }
      const found = this.reviewItem(team, before, item);
      problems.push(...found.problems);
      if (found.problems.length === 0) {
        measured.set(item.id, found.measured);
        sound.push(item);
      }
    }
    problems.push(...clashesIn(team, sound));
    return { hash, scope: this.scopeOf(team), problems, measured };
  }

  /** What the ticked items of a card would bring the text's size to, all of them made at once. */
  async measureSelection(
    runId: string,
    selection: {
      cardSeq: number;
      ids: readonly string[];
      choices?: RecommendationChoices;
    },
  ): Promise<RecommendationsTextChange> {
    const card = await readCard(
      this.itemDao,
      runId,
      selection.cardSeq,
      this.em.fork(),
    );
    const ids = card.items
      .filter((item) => selection.ids.includes(item.id) && carriesEdits(item))
      .map((item) => item.id);
    if (ids.length === 0 || card.team === undefined) {
      return { textChange: null, unavailable: null };
    }
    const library = await this.library(card.team.slug);
    if (library === null) {
      return unavailable('the team is no longer in the library');
    }
    const picked = cardEditsOf(card, ids, selection.choices ?? {}, library);
    if (!picked.ok) {
      return unavailable(picked.message);
    }
    const edited = editTeam(library.team, picked.edits, ANALYSIS_EDIT_COPY);
    return edited.ok
      ? {
          textChange: this.textChange(
            library.team,
            this.memberSizes(library.team),
            edited.team,
          ),
          unavailable: null,
        }
      : unavailable(edited.message);
  }

  private reviewItem(
    team: Team,
    before: ReadonlyMap<string, TextSize>,
    item: RecommendationItem,
  ): { problems: string[]; measured: MeasuredTeamItem } {
    const problems = misquotesIn(team, item);
    const options: NonNullable<MeasuredTeamItem['options']> = new Map();
    const measured: MeasuredTeamItem = {};
    for (const variant of variantsOf(item)) {
      const label = labelOf(item, variant);
      const foreign = notEnglishInEdits(variant.edits);
      if (foreign !== null) {
        problems.push(
          `NOT_ENGLISH — ${label}: team instructions are written in English, and this would write "${foreign}": send the same rule in English, a literal phrase in quotes or backticks excepted`,
        );
      }
      const edited = editTeam(team, variant.edits, ANALYSIS_EDIT_COPY);
      if (!edited.ok) {
        problems.push(`${label}: ${edited.error} — ${edited.message}`);
        continue;
      }
      if (diffTeams(team, edited.team).identical) {
        problems.push(`${label}: its edits leave the team as it is`);
        continue;
      }
      const result = {
        changes: textEditsOf(team, variant.edits) ?? [],
        textChange: this.textChange(team, before, edited.team),
      };
      if (variant.option === null) {
        Object.assign(measured, result);
      } else {
        options.set(variant.option, result);
      }
    }
    if (options.size > 0) {
      measured.options = options;
    }
    return { problems, measured };
  }

  private textChange(
    team: Team,
    before: ReadonlyMap<string, TextSize>,
    edited: Team,
  ): InstructionTextChange {
    const after = this.memberSizes(edited);
    const none = sizeOf(0);
    return {
      team: {
        before: sizeOf(teamTextChars(team)),
        after: sizeOf(teamTextChars(edited)),
      },
      members: [...new Set([...before.keys(), ...after.keys()])].flatMap(
        (memberId) => {
          const was = before.get(memberId) ?? none;
          const is = after.get(memberId) ?? none;
          return was.chars === is.chars
            ? []
            : [{ memberId, before: was, after: is }];
        },
      ),
    };
  }

  private memberSizes(team: Team): Map<string, TextSize> {
    return new Map(
      this.sizes
        .measure({ team })
        .members.map((member) => [member.memberId, sizeOf(member.totalChars)]),
    );
  }

  private scopeOf(team: Team): InstructionReviewScope {
    return {
      ...sizeOf(teamTextChars(team)),
      fields: teamTextFields(team).length,
      members: team.members.length,
    };
  }

  private async library(slug: string): Promise<LibraryTeam | null> {
    const file = await readTeamSource(this.store.locate(slug).path).catch(
      () => null,
    );
    return file === null
      ? null
      : { team: parseTeamYaml(file.source), hash: file.hash };
  }
}

function unavailable(why: string): RecommendationsTextChange {
  return { textChange: null, unavailable: why };
}

function misquotesIn(team: Team, item: RecommendationItem): string[] {
  const fields = new Map(
    teamTextFields(team).map((field) => [field.path, field.text]),
  );
  return (item.sources ?? []).flatMap(({ path, quote }) => {
    const text = fields.get(path);
    if (text === undefined) {
      return [
        `${item.id}: sources names ${path}, which is no text of the team — view=instructions lists every field's path`,
      ];
    }
    return text.includes(quote)
      ? []
      : [
          `${item.id}: the quote from ${path} ("${quote.length > 60 ? `${quote.slice(0, 60)}…` : quote}") is not in it word for word — copy it from view=instructions section="texts"`,
        ];
  });
}

/** One way an item could be written, made alone on the library's copy. */
interface TriedVariant {
  item: string;
  label: string;
  edits: TeamEdit[];
  /** Where each edit landed. */
  landed: string[];
}

/**
 * Every pair of items the user could tick together and get a broken team or
 * lose one of the two edits: the second no longer applies after the first, sets
 * or removes what the first wrote, or leaves a team that cannot load. Each
 * option stands for its item in turn, since any of them may be picked.
 */
function clashesIn(team: Team, items: readonly RecommendationItem[]): string[] {
  const tried = items.flatMap((item) =>
    variantsOf(item).map((variant): TriedVariant => {
      const alone = applyTeamEdits(team, variant.edits, ANALYSIS_EDIT_COPY);
      return {
        item: item.id,
        label: labelOf(item, variant),
        edits: variant.edits,
        landed: alone.ok ? alone.landed : [],
      };
    }),
  );
  return tried.flatMap((first, index) =>
    tried.slice(index + 1).flatMap((second) => {
      const why =
        first.item === second.item ? null : clashOf(team, first, second);
      return why === null
        ? []
        : [
            `${first.label} and ${second.label} cannot both be applied (${why}) — the user may tick both, so merge them into one item or anchor each on words the other leaves alone`,
          ];
    }),
  );
}

function clashOf(
  team: Team,
  first: TriedVariant,
  second: TriedVariant,
): string | null {
  for (const [index, edit] of second.edits.entries()) {
    const at = second.landed[index];
    const lost =
      'find' in edit || at === undefined
        ? undefined
        : first.landed.find(
            (path) =>
              path === at ||
              path.startsWith(`${at}/`) ||
              at.startsWith(`${path}/`),
          );
    if (lost !== undefined) {
      return `both write ${lost}`;
    }
  }
  const both = editTeam(
    team,
    [...first.edits, ...second.edits],
    ANALYSIS_EDIT_COPY,
  );
  return both.ok ? null : both.message;
}
