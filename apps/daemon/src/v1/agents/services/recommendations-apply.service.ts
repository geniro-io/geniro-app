import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable } from '@nestjs/common';
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@packages/common';

import {
  type CardRecommendationItem,
  HOST_RECOMMENDATION_MARKS_TOOL,
  HOST_TEAM_CHANGE_TOOL,
  type ItemWire,
  type RecommendationChoices,
} from '../chat.types';
import { ItemDao } from '../dao/item.dao';
import { RunDao } from '../dao/run.dao';
import { isAnalysisRun } from '../utils/analysed-runs';
import { keepCardAsReport } from '../utils/keep-as-report';
import { appliesOf, readCard } from '../utils/recommendations-card';
import { ChatService } from './chat.service';

/** What the card's Apply sends — see `ApplyRecommendationsDto`. */
export interface ApplyRecommendations {
  cardSeq: number;
  ids: string[];
  /** The option picked for each applied contradiction, by item id. */
  choices?: RecommendationChoices;
  note?: string;
  clientMessageId: string;
}

/**
 * The card's Apply: composes the user message that tells the analysis agent
 * exactly which items to apply, and sends it with the selection persisted on
 * the message row (`payload.apply`) — the record `save_team_change` checks
 * every write against, so an item nobody selected cannot be saved.
 *
 * The message carries every selected item in FULL rather than naming ids, so
 * it does not depend on the resumed session still holding the analysis.
 */
@Injectable()
export class RecommendationsApplyService {
  /** `runId:cardSeq` of each card an Apply or a keep is settling right now. */
  private readonly settling = new Set<string>();

  constructor(
    private readonly em: EntityManager,
    private readonly runDao: RunDao,
    private readonly itemDao: ItemDao,
    private readonly chats: ChatService,
  ) {}

  apply(runId: string, input: ApplyRecommendations): Promise<ItemWire> {
    return this.oncePerCard(runId, input.cardSeq, () =>
      this.applyNow(runId, input),
    );
  }

  /**
   * Keep the card as a report: every item skipped, an Apply row naming them all
   * with `action: 'report'`, no turn. A system analysis keeps through its own
   * route, which also settles its ledger.
   */
  keep(runId: string, cardSeq: number): Promise<ItemWire> {
    return this.oncePerCard(runId, cardSeq, () => this.keepNow(runId, cardSeq));
  }

  /** One settling press per card at a time: two at once would both pass `ALREADY_APPLIED`. */
  private async oncePerCard(
    runId: string,
    cardSeq: number,
    work: () => Promise<ItemWire>,
  ): Promise<ItemWire> {
    const key = `${runId}:${cardSeq}`;
    if (this.settling.has(key)) {
      throw new ConflictException(
        'ALREADY_APPLIED',
        `the card at seq ${cardSeq} is already being applied`,
      );
    }
    this.settling.add(key);
    try {
      return await work();
    } finally {
      this.settling.delete(key);
    }
  }

  private async applyNow(
    runId: string,
    input: ApplyRecommendations,
  ): Promise<ItemWire> {
    const em = this.em.fork();
    const run = await this.runDao.getById(runId, em);
    if (run === null) {
      throw new NotFoundException('RUN_NOT_FOUND', `no run: ${runId}`);
    }
    if (!isAnalysisRun(run) && run.editsTeamSlug === null) {
      throw new ConflictException(
        'NOT_AN_ANALYSIS',
        "recommendations are applied only in an analysis chat or a team's builder chat",
      );
    }
    const card = await readCard(this.itemDao, runId, input.cardSeq, em);
    // One Apply per card: the newest Apply is what `save_team_change`
    // may write, so a second press from a window that cannot see the first
    // would silently re-open the selection.
    const applies = await appliesOf(this.itemDao, runId, em);
    if (applies.some((apply) => apply.cardSeq === input.cardSeq)) {
      throw new ConflictException(
        'ALREADY_APPLIED',
        `the card at seq ${input.cardSeq} has already been applied`,
      );
    }
    const byId = new Map(card.items.map((item) => [item.id, item]));
    const unknown = input.ids.filter((id) => !byId.has(id));
    if (unknown.length > 0) {
      throw new BadRequestException(
        'UNKNOWN_RECOMMENDATION',
        `the card has no ${unknown.join(', ')}`,
      );
    }
    const ids = [...new Set(input.ids)];
    const split = card.items.find(
      (item) =>
        item.movesWith !== undefined &&
        ids.includes(item.id) !== ids.includes(item.movesWith),
    );
    if (split !== undefined) {
      throw new BadRequestException(
        'MOVE_SPLIT',
        `${split.id} and ${split.movesWith} are one move: apply both or neither`,
      );
    }
    const selected = ids.map((id) => byId.get(id)!);
    const choices = choicesFor(selected, input.choices ?? {});
    return this.chats.sendMessage(
      runId,
      composeApplyMessage(
        input.cardSeq,
        selected,
        card.items.filter((item) => !ids.includes(item.id)),
        input.note,
        choices,
      ),
      [],
      {
        clientMessageId: input.clientMessageId,
        apply: {
          cardSeq: input.cardSeq,
          ids,
          ...(Object.keys(choices).length === 0 ? {} : { choices }),
        },
      },
    );
  }

  private async keepNow(runId: string, cardSeq: number): Promise<ItemWire> {
    const em = this.em.fork();
    const run = await this.runDao.getById(runId, em);
    if (run === null) {
      throw new NotFoundException('RUN_NOT_FOUND', `no run: ${runId}`);
    }
    if (!isAnalysisRun(run) && run.editsTeamSlug === null) {
      throw new ConflictException(
        'NOT_AN_ANALYSIS',
        "recommendations are kept only in an analysis chat or a team's builder chat",
      );
    }
    const card = await readCard(this.itemDao, runId, cardSeq, em);
    if (card.sourceKind === 'system') {
      throw new ConflictException(
        'NOT_AN_ANALYSIS',
        'a system analysis keeps its card through its own route',
      );
    }
    if (card.items.length === 0) {
      throw new ConflictException(
        'NOTHING_TO_KEEP',
        `the card at seq ${cardSeq} has no items`,
      );
    }
    const applies = await appliesOf(this.itemDao, runId, em);
    if (applies.some((apply) => apply.cardSeq === cardSeq)) {
      throw new ConflictException(
        'ALREADY_APPLIED',
        `the card at seq ${cardSeq} has already been applied`,
      );
    }
    return (await keepCardAsReport(this.chats, runId, cardSeq, card)).apply;
  }
}

/** The option picked for each selected contradiction, refused while one has none. */
function choicesFor(
  selected: readonly CardRecommendationItem[],
  choices: RecommendationChoices,
): RecommendationChoices {
  const picked: RecommendationChoices = {};
  for (const { id, options } of selected) {
    if (options === undefined) {
      continue;
    }
    const choice = choices[id];
    if (!options.some((option) => option.id === choice)) {
      throw new BadRequestException(
        'CHOICE_NEEDED',
        `${id} is a contradiction: pick one of its options before applying it`,
      );
    }
    picked[id] = choice!;
  }
  return picked;
}

/** What an item changes as the Apply tells it: its text, or that the card holds its edits. */
function changeLines(
  item: CardRecommendationItem,
  choice: string | undefined,
): string[] {
  const option = item.options?.find((each) => each.id === choice);
  const changes = option?.changes ?? item.changes;
  if (item.edits === undefined && item.options === undefined) {
    return ['Change:', item.change];
  }
  return [
    ...(option === undefined
      ? []
      : [`The user picked option ${option.id}: ${option.label}`]),
    `Change: the edits on the card, written by ${HOST_TEAM_CHANGE_TOOL} from this id${
      changes === undefined
        ? ''
        : ` (${[...new Set(changes.map((change) => change.path))].join(', ')})`
    }`,
  ];
}

/** The Apply message: every selected item in full, then what to leave alone. */
export function composeApplyMessage(
  cardSeq: number,
  selected: readonly CardRecommendationItem[],
  unselected: readonly CardRecommendationItem[],
  note: string | undefined,
  choices: RecommendationChoices = {},
): string {
  const blocks = selected.map((item) =>
    [
      `### ${item.id} · ${item.title}`,
      `Target: ${item.target} · ${item.territory} · ${item.kind} · ${item.location}`,
      ...(item.document === undefined
        ? []
        : [`Document: ${item.document.place}`]),
      ...(item.movesWith === undefined
        ? []
        : [`Moves with: ${item.movesWith}`]),
      ...changeLines(item, choices[item.id]),
    ].join('\n'),
  );
  const lines = [
    `Apply these recommendations from the card at seq ${cardSeq} — exactly these, nothing else:`,
    '',
    blocks.join('\n\n'),
  ];
  if (unselected.length > 0) {
    lines.push(
      '',
      `Not selected — leave alone: ${unselected.map((item) => item.id).join(', ')}.`,
    );
  }
  const trimmed = note?.trim() ?? '';
  if (trimmed !== '') {
    lines.push('', `Note from the user: ${trimmed}`);
  }
  lines.push(
    '',
    `When done, call ${HOST_RECOMMENDATION_MARKS_TOOL} with cardSeq ${cardSeq} and an outcome for each of: ${selected.map((item) => item.id).join(', ')}.`,
  );
  return lines.join('\n');
}
