import type { Meta, StoryObj } from '@storybook/react-vite';

import { boardCard } from '../__fixtures__/board-cards';
import { questionRequest } from '../__fixtures__/open-requests';
import { stubThreadContextReader } from '../__fixtures__/thread-context-reader';
import { STORY_REPLY_SENDER } from '../__fixtures__/thread-reply-sender';
import {
  ThreadDoneDismissalsContext,
  ThreadFinishKeysContext,
} from '../chats/thread-done-context';
import { ThreadContextReaderContext } from '../chats/thread-question-context';
import { ThreadReplyContext } from '../chats/thread-reply';
import { ThreadOpenContext } from '../chats/thread-title';
import { ThreadArchiveContext } from '../components/thread-archive';
import { CardLayoutProvider } from '../components/transcript-card';
import { AttentionCardBody } from './attention-card';

const READER = stubThreadContextReader(() => Promise.resolve([]), {
  artifacts: () =>
    Promise.resolve([
      {
        artifactId: 'plan',
        version: 2,
        title: 'Plan — billing export in three steps',
        summary: null,
        key: 'k',
        kind: 'plan',
      },
      {
        artifactId: 'acceptance',
        version: 1,
        title: 'Acceptance — billing export',
        summary: null,
        key: 'k',
        kind: 'acceptance',
      },
    ]),
});

const LONG_REPORT = [
  'The billing export now writes one file per account.',
  '',
  'Checks are green on the pull request and the branch is rebased on main.',
  'The ship label is the only thing left before it merges.',
  '',
  'Screenshots of the export dialog are on the acceptance page.',
].join('\n');

const meta = {
  title: 'Command center/AttentionCardBody',
  component: AttentionCardBody,
  args: {
    card: {
      key: 'request:q:q-1',
      at: null,
      kind: 'question',
      request: questionRequest('q', 'q-1', { title: 'Fix the login redirect' }),
    },
    onAnswer: () => undefined,
    onCloseItem: () => undefined,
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
              <ThreadReplyContext.Provider value={STORY_REPLY_SENDER}>
                <ThreadArchiveContext.Provider value={() => () => undefined}>
                  <CardLayoutProvider value="gallery">
                    <div className="w-[560px] bg-background p-4">{story()}</div>
                  </CardLayoutProvider>
                </ThreadArchiveContext.Provider>
              </ThreadReplyContext.Provider>
            </ThreadOpenContext.Provider>
          </ThreadFinishKeysContext.Provider>
        </ThreadDoneDismissalsContext.Provider>
      </ThreadContextReaderContext.Provider>
    ),
  ],
} satisfies Meta<typeof AttentionCardBody>;

export default meta;
type Story = StoryObj<typeof meta>;

/** A thread's question under the Inbox status line, with its own answer buttons. */
export const Question: Story = {};

/** A finish that needs the user: what happened, the decision, typed pages with the main one first, Reply as the primary. */
export const NeedsDecision: Story = {
  args: {
    card: {
      key: 'finished:t1',
      at: null,
      kind: 'decision',
      card: boardCard('t1', {
        column: 'done',
        title: 'Ship the billing export so each account gets its own file',
        outcome: {
          summary: 'PR #412 is ready to merge; checks are green.',
          needsYou: 'Decide whether to add the ship label to PR #412.',
          mainPage: 'acceptance',
        },
        agentReport: LONG_REPORT,
      }),
    },
  },
};

/** A finished thread that needs nothing: No action needed, Archive as the primary. */
export const Finished: Story = {
  args: {
    card: {
      key: 'finished:t1',
      at: null,
      kind: 'finished',
      card: boardCard('t1', {
        column: 'done',
        title: 'Rename the export folder',
        outcome: { summary: 'The folder is renamed everywhere.', needsYou: '' },
      }),
    },
  },
};

/** A chat whose conversation the user has open in a terminal: what to close, and Open chat. */
export const TerminalToClose: Story = {
  args: {
    card: {
      key: 'terminal:t3',
      at: null,
      kind: 'terminal',
      thread: {
        runId: 't3',
        title: 'Move the billing export to one file per account',
        awaiting: 'terminal',
        lastActivityAt: '2026-11-27T10:00:00.000Z',
      },
    },
  },
};

/** A failed solo thread: Retry first, Archive set apart. */
export const Failed: Story = {
  args: {
    card: {
      key: 'failed:t2',
      at: null,
      kind: 'failed',
      card: boardCard('t2', { status: 'failed', title: 'Migrate the cache' }),
    },
    onRetry: () => Promise.resolve(),
  },
};
