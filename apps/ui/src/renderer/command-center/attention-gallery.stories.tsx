import type { Meta, StoryObj } from '@storybook/react-vite';

import { boardCard } from '../__fixtures__/board-cards';
import {
  approvalRequest,
  questionRequest,
} from '../__fixtures__/open-requests';
import { stubThreadContextReader } from '../__fixtures__/thread-context-reader';
import {
  STORY_DESTINATIONS,
  STORY_REPLY_SENDER,
} from '../__fixtures__/thread-destinations';
import {
  ThreadDoneDismissalsContext,
  ThreadFinishKeysContext,
} from '../chats/thread-done-context';
import { ThreadContextReaderContext } from '../chats/thread-question-context';
import { ThreadReplyContext } from '../chats/thread-reply';
import {
  ThreadDestinationsContext,
  ThreadOpenContext,
} from '../chats/thread-title';
import { AttentionCardBody } from './attention-card';
import { AttentionGallery } from './attention-gallery';
import { type AttentionCard, attentionCountsOf } from './use-attention-cards';

const READER = stubThreadContextReader(() => Promise.resolve([]));

const QUESTION: AttentionCard = {
  key: 'request:q:q-1',
  at: '2026-11-27T08:00:00.000Z',
  kind: 'question',
  request: questionRequest('q', 'q-1', { title: 'Fix the login redirect' }),
};
const APPROVAL: AttentionCard = {
  key: 'request:a:a-1',
  at: '2026-11-27T09:00:00.000Z',
  kind: 'approval',
  request: approvalRequest('a', 'a-1', { title: 'Rebase billing on main' }),
};
const FAILED: AttentionCard = {
  key: 'failed:t2',
  at: '2026-11-27T09:30:00.000Z',
  kind: 'failed',
  card: boardCard('t2', { status: 'failed', title: 'Migrate the cache' }),
};
const FINISHED: AttentionCard = {
  key: 'finished:t1',
  at: '2026-11-27T10:00:00.000Z',
  kind: 'finished',
  card: boardCard('t1', { column: 'done', title: 'Ship the release' }),
};

const ALL_KINDS: AttentionCard[] = [QUESTION, APPROVAL, FAILED, FINISHED];

const meta = {
  title: 'Command center/AttentionGallery',
  component: AttentionGallery,
  args: {
    open: true,
    onClose: () => undefined,
    cards: ALL_KINDS,
    counts: attentionCountsOf(ALL_KINDS),
    phone: false,
    renderCard: (card) => (
      <AttentionCardBody card={card} onAnswer={() => undefined} />
    ),
  },
  decorators: [
    (story) => (
      <ThreadContextReaderContext.Provider value={READER}>
        <ThreadDoneDismissalsContext.Provider
          value={{
            through: new Map(),
            finishes: new Map(),
            dismissedAt: new Map(),
            dismiss: () => undefined,
          }}>
          <ThreadFinishKeysContext.Provider value={new Map([['t1', 'fk-t1']])}>
            <ThreadOpenContext.Provider value={() => undefined}>
              <ThreadDestinationsContext.Provider value={STORY_DESTINATIONS}>
                <ThreadReplyContext.Provider value={STORY_REPLY_SENDER}>
                  {story()}
                </ThreadReplyContext.Provider>
              </ThreadDestinationsContext.Provider>
            </ThreadOpenContext.Provider>
          </ThreadFinishKeysContext.Provider>
        </ThreadDoneDismissalsContext.Provider>
      </ThreadContextReaderContext.Provider>
    ),
  ],
} satisfies Meta<typeof AttentionGallery>;

export default meta;
type Story = StoryObj<typeof meta>;

/** One card at a time, every kind it draws: a question, an approval, a failed thread and a finished one. */
export const AllKinds: Story = {};

/** One source could not be read: the cards it has stay, with the reason and Retry above them. */
export const ReadFailed: Story = {
  args: {
    loaded: true,
    error:
      'Finished threads and decisions waiting for you could not be read.',
    onRetry: () => undefined,
  },
};

/** Nothing could be shown because a source failed: never "All caught up". */
export const ReadFailedEmpty: Story = {
  args: {
    ...ReadFailed.args,
    cards: [],
    counts: attentionCountsOf([]),
  },
};

/** Two questions: the pager under the card counts them. */
export const Questions: Story = {
  args: {
    cards: [QUESTION, { ...QUESTION, key: 'request:q:q-2' }],
    counts: attentionCountsOf([QUESTION, QUESTION]),
  },
};

/** A thread that failed and one that finished: their Open chat, Archive and Dismiss, centred. */
export const FailedAndFinished: Story = {
  args: {
    cards: [FAILED, FINISHED],
    counts: attentionCountsOf([FAILED, FINISHED]),
  },
};

/** On a phone the gallery fills the screen. */
export const Phone: Story = { args: { phone: true } };

/** Nothing waits on the user. */
export const AllCaughtUp: Story = {
  args: { cards: [], counts: attentionCountsOf([]) },
};
