import type { ProfileColor } from '../../shared/contracts';
import { questionsOfRow } from '../chats/approval-card';
import { plainPreview } from '../chats/brief-text';
import type { ThreadFaceLook } from '../components/thread-face';
import type { ThreadIdentity } from '../components/thread-head';
import { decisionTextOf, outcomeOutdatedOf } from './board-attention';
import {
  type AttentionCard,
  type AttentionKind,
  cardRunId,
  needsYouNow,
} from './use-attention-cards';
import { askWordsOf } from './use-open-requests';

/** What a thread's row in the chat list says the user owes it. */
export interface ThreadNeed {
  /** How many cards of the thread wait. */
  count: number;
  /** What to do, in one word; null for a thread that only finished. */
  word: string | null;
  text: string | null;
}

const NEED_WORD: Partial<Record<AttentionKind, string>> = {
  question: 'Answer',
  approval: 'Approve',
  decision: 'Decide',
  failed: 'Retry',
  unsent: 'Resend',
  'unsent-reply': 'Resend',
};

/** The one line a card is about: its question, the call it holds, what is to be decided, why it failed. */
export function cardLineOf(card: AttentionCard): string {
  switch (card.kind) {
    case 'question':
    case 'approval':
    case 'unsent':
      return askWordsOf(card.request);
    case 'decision':
      return (
        decisionTextOf(card.card.run, outcomeOutdatedOf(card.card)) ??
        titleOf(card.card.run.title)
      );
    case 'failed':
      return card.card.failure ?? 'The turn failed.';
    case 'finished':
      return card.card.activity ?? titleOf(card.card.run.title);
    case 'unsent-reply':
      return 'Your reply did not go out.';
    case 'review':
      return card.line;
    case 'notice':
      return NOTICE_LINE[card.notice.kind];
  }
}

function titleOf(title: string | null | undefined): string {
  return title ?? 'Untitled thread';
}

const NOTICE_LINE: Record<
  Extract<AttentionCard, { kind: 'notice' }>['notice']['kind'],
  string
> = {
  'app-update': 'Geniro has an update.',
  'agent-updates': 'An agent has an update.',
  'agent-sign-in': 'An agent is signed out.',
  'share-sign-in': 'A share waits for a sign-in.',
  'memory-conflicts': 'Some memories contradict each other.',
};

const REVIEW_TITLE = {
  memory: 'Memory to review',
  lesson: 'Lesson to review',
  knowledge: 'Document to review',
} as const;

/** What each thread waits on the user for, most urgent card first, by run id. */
export function threadNeedsOf(
  cards: readonly AttentionCard[],
): ReadonlyMap<string, ThreadNeed> {
  const needs = new Map<string, ThreadNeed>();
  for (const card of cards) {
    const runId = cardRunId(card);
    if (runId === null || !needsYouNow(card)) {
      continue;
    }
    const known = needs.get(runId);
    if (known !== undefined) {
      needs.set(runId, { ...known, count: known.count + 1 });
      continue;
    }
    const word = NEED_WORD[card.kind] ?? null;
    needs.set(runId, {
      count: 1,
      word,
      text: word === null ? null : plainPreview(cardLineOf(card)),
    });
  }
  return needs;
}

/** The first card as the chat list draws it, and the kinds of those whose edges show under it. */
export interface InboxStackView {
  key: string;
  kind: AttentionKind;
  /** Null for a card no thread stands behind. */
  face: ThreadFaceLook | null;
  who: string;
  /** "asks", "failed": what it did, before its age. */
  verb: string;
  at: string | null;
  line: string;
  /** The thread, where the card offers no options. */
  title: string;
  projectColor: ProfileColor | null;
  /** The options of its one question, in order; empty for any other card. */
  options: readonly string[];
  /** Whether it asks something of the user now, which draws its bar. */
  urgent: boolean;
  behind: readonly AttentionKind[];
}

const VERB: Record<AttentionKind, string> = {
  question: 'asks',
  approval: 'needs approval',
  unsent: 'not sent',
  'unsent-reply': 'not sent',
  decision: 'needs a decision',
  failed: 'failed',
  finished: 'finished',
  review: 'to review',
  notice: 'in Settings',
};

/** How many cards' edges show under the first: one of two, two of three to seven, three of more. */
export function edgesUnder(cards: number): number {
  return cards < 2 ? 0 : cards < 3 ? 1 : cards < 8 ? 2 : 3;
}

function optionsOf(card: AttentionCard): readonly string[] {
  if (card.kind !== 'question') {
    return [];
  }
  const questions = questionsOfRow(card.request.item.payload);
  return questions.length === 1 ? questions[0]!.options : [];
}

export function inboxStackOf(
  cards: readonly AttentionCard[],
  identities: ReadonlyMap<string, ThreadIdentity>,
): InboxStackView | null {
  const [first] = cards;
  if (first === undefined) {
    return null;
  }
  const runId = cardRunId(first);
  const identity = runId === null ? undefined : identities.get(runId);
  return {
    key: first.key,
    kind: first.kind,
    face: identity?.face ?? null,
    who:
      runId === null
        ? 'Geniro'
        : identity?.face.kind === 'manager'
          ? identity.title
          : (identity?.agentLabel ?? 'Agent'),
    verb: VERB[first.kind],
    at: first.at,
    line: plainPreview(cardLineOf(first)),
    title:
      first.kind === 'review'
        ? REVIEW_TITLE[first.review]
        : first.kind === 'notice'
          ? 'Settings'
          : (identity?.title ?? ''),
    projectColor: identity?.projectColor ?? null,
    options: optionsOf(first),
    urgent: needsYouNow(first) && first.kind !== 'finished',
    behind: cards
      .slice(1, 1 + edgesUnder(cards.length))
      .map(({ kind }) => kind),
  };
}
