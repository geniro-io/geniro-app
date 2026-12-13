import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';

import type {
  CardRecommendationItem,
  RecommendationChoices,
  RecommendationsPayload,
  TeamTextEdit,
} from '../../agents/chat.types';
import { notEnglishInEdits } from '../../agents/utils/english-text';
import type { Team } from '../teams.types';
import { applyTeamEdits, type TeamEdit, valueAt } from './team-edits';

/** Where an analysis copies a `find` from. */
export const ANALYSIS_EDIT_COPY =
  'view="instructions" or view="team", as the decoded string rather than its JSON escapes';

/** The old text a card shows of one edit at most; the new text is always whole. */
const SHOWN_BEFORE_CHARS = 12_000;

function shownText(value: unknown): string | null {
  return value === undefined
    ? null
    : typeof value === 'string'
      ? value
      : Array.isArray(value) && value.every((each) => typeof each === 'string')
        ? value.join(', ')
        : JSON.stringify(value, null, 2);
}

/** The old text a card shows, with the hash of all of it where it is cut, so a change past the cut is still noticed. */
function shownBefore(
  text: string | null,
): Pick<TeamTextEdit, 'before' | 'beforeHash'> {
  return text === null || text.length <= SHOWN_BEFORE_CHARS
    ? { before: text }
    : {
        before: `${text.slice(0, SHOWN_BEFORE_CHARS)}\n… (${text.length - SHOWN_BEFORE_CHARS} more characters)`,
        beforeHash: createHash('sha256')
          .update(text)
          .digest('hex')
          .slice(0, 16),
      };
}

/** What each edit takes out and puts in, made one after another on `team`; null when one does not apply. */
export function textEditsOf(
  team: Team,
  edits: readonly TeamEdit[],
): TeamTextEdit[] | null {
  let doc: unknown = team;
  const changes: TeamTextEdit[] = [];
  for (const edit of edits) {
    const applied = applyTeamEdits(doc, [edit], ANALYSIS_EDIT_COPY);
    if (!applied.ok) {
      return null;
    }
    const path = applied.landed[0]!;
    changes.push(
      'find' in edit
        ? {
            path,
            ...shownBefore(edit.find),
            after: edit.replace === '' ? null : edit.replace,
          }
        : {
            path,
            ...shownBefore(shownText(valueAt(doc, edit.path))),
            after: 'remove' in edit ? null : shownText(edit.value),
          },
    );
    doc = applied.team;
  }
  return changes;
}

/** An item's edits and how the card showed them: its own, or those of the option picked. */
function pickedEdits(
  item: CardRecommendationItem,
  choices: RecommendationChoices,
): { edits: TeamEdit[]; changes: TeamTextEdit[] | undefined } | null {
  const picked =
    item.options === undefined
      ? item
      : item.options.find((option) => option.id === choices[item.id]);
  return picked?.edits === undefined
    ? null
    : { edits: picked.edits, changes: picked.changes };
}

export type CardEdits =
  | { ok: true; edits: TeamEdit[] }
  | { ok: false; error: string; message: string };

/** Whether a card's team items carry their own edits; one filed before they did names only prose. */
export function carriesEdits(item: CardRecommendationItem): boolean {
  return item.edits !== undefined || item.options !== undefined;
}

/**
 * The edits a save or a proposal made under applied recommendations writes:
 * the card's own, so the user gets the text they read. `sent` is what the
 * agent passed itself, taken only for items whose card carries no edits, and
 * held to English as the card's are.
 */
export function appliedEditsOf(
  applied: {
    card: RecommendationsPayload;
    choices: RecommendationChoices;
  } | null,
  ids: readonly string[],
  sent: readonly TeamEdit[] | null,
  current: { team: Team; hash: string },
): CardEdits {
  if (sent === null) {
    return applied === null
      ? {
          ok: false,
          error: 'CARD_GONE',
          message: 'the card these items were filed on can no longer be read',
        }
      : cardEditsOf(applied.card, ids, applied.choices, current);
  }
  const onCard = (applied?.card.items ?? [])
    .filter((item) => ids.includes(item.id) && carriesEdits(item))
    .map((item) => item.id);
  if (onCard.length > 0) {
    return {
      ok: false,
      error: 'EDITS_ON_CARD',
      message: `${onCard.join(', ')} ${onCard.length === 1 ? 'carries its' : 'carry their'} own edits on the card the user applied: leave \`edits\` out and name only the ids`,
    };
  }
  const foreign = notEnglishInEdits(sent);
  return foreign === null
    ? { ok: true, edits: [...sent] }
    : {
        ok: false,
        error: 'NOT_ENGLISH',
        message: `team instructions are written in English, and this would write "${foreign}" — send the same rule in English`,
      };
}

/**
 * The edits of the card's items in `ids`, in the card's order, as one change —
 * refused when the team has moved on under an item, so what is written is the
 * text the user read and nothing newer is overwritten.
 */
export function cardEditsOf(
  card: Pick<RecommendationsPayload, 'items' | 'team'>,
  ids: readonly string[],
  choices: RecommendationChoices,
  current: { team: Team; hash: string },
): CardEdits {
  const edits: TeamEdit[] = [];
  for (const item of card.items) {
    if (!ids.includes(item.id)) {
      continue;
    }
    const picked = pickedEdits(item, choices);
    if (picked === null) {
      return item.options === undefined
        ? {
            ok: false,
            error: 'NO_EDITS',
            message: `${item.id} carries no edits of its own`,
          }
        : {
            ok: false,
            error: 'CHOICE_NEEDED',
            message: `${item.id} is a contradiction with no option picked`,
          };
    }
    if (card.team?.hash !== current.hash) {
      const now = textEditsOf(current.team, picked.edits);
      if (
        now === null ||
        (picked.changes !== undefined &&
          !isDeepStrictEqual(now, picked.changes))
      ) {
        return {
          ok: false,
          error: 'CHANGED_UNDER_CARD',
          message: `the text ${item.id} changes is no longer what the card showed — the team was edited since`,
        };
      }
    }
    edits.push(...picked.edits);
  }
  return { ok: true, edits };
}
