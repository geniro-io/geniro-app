import type { Meta, StoryObj } from '@storybook/react-vite';

import type { GitChange } from '../../shared/contracts';
import { ChangesReviewDialog } from './changes-review-dialog';
import { ThreadUiMemoryContext } from './thread-ui-memory';
import type { ReviewComment, ReviewController } from './use-review-comments';

const FOLDER = '/work/atlas-web';

const RETRY_DIFF = [
  'diff --git a/src/payments/retry-worker.ts b/src/payments/retry-worker.ts',
  'index 1111111..2222222 100644',
  '--- a/src/payments/retry-worker.ts',
  '+++ b/src/payments/retry-worker.ts',
  '@@ -41,3 +41,3 @@ async function charge(order, attempt) {',
  '   async function charge(order, attempt) {',
  '-    const key = randomUUID();',
  '+    const key = `${order.id}:${attempt.group}`;',
  '     return gateway.charge(order.total, { idempotencyKey: key });',
  '@@ -58,2 +58,3 @@ async function charge(order, attempt) {',
  '     if (attempt.count > MAX_RETRIES) {',
  '+      await attempts.close(attempt.group);',
  '       return giveUp(order);',
].join('\n');

const SMALL_DIFF = (path: string, added: string): string =>
  [
    `diff --git a/${path} b/${path}`,
    'index 3333333..4444444 100644',
    `--- a/${path}`,
    `+++ b/${path}`,
    '@@ -1,2 +1,3 @@',
    ' export const attempts = 1;',
    `+${added}`,
    ' export const done = true;',
  ].join('\n');

const FILES: GitChange[] = [
  {
    path: 'src/payments/retry-worker.ts',
    status: 'modified',
    oldPath: null,
    diff: RETRY_DIFF,
    added: 18,
    removed: 6,
  },
  {
    path: 'src/payments/payment-attempts.repo.ts',
    status: 'modified',
    oldPath: null,
    diff: SMALL_DIFF(
      'src/payments/payment-attempts.repo.ts',
      'export const group = 2;',
    ),
    added: 42,
    removed: 0,
  },
  {
    path: 'src/payments/retry-worker.spec.ts',
    status: 'added',
    oldPath: null,
    diff: SMALL_DIFF(
      'src/payments/retry-worker.spec.ts',
      'it("closes the group", () => {});',
    ),
    added: 64,
    removed: 0,
  },
];

function draft(
  id: string,
  number: number,
  line: number,
  quote: string,
  body: string,
): ReviewComment {
  return {
    id,
    number,
    folder: FOLDER,
    path: 'src/payments/retry-worker.ts',
    side: 'new',
    startLine: line,
    endLine: line,
    quote,
    body,
    status: 'draft',
    sentSeq: null,
    sentAt: null,
    agentStatus: null,
    agentReply: null,
    agentRepliedAt: null,
    agentMemberId: null,
    createdAt: '2026-11-30T10:00:00.000Z',
    updatedAt: '2026-11-30T10:00:00.000Z',
  };
}

const REVIEW: ReviewController = {
  comments: [
    draft(
      'c42',
      1,
      42,
      '    const key = `${order.id}:${attempt.group}`;',
      'What is the group for a manual re-charge from the back office?',
    ),
    draft(
      'c59',
      2,
      59,
      '      await attempts.close(attempt.group);',
      'Close the group before giving up — good. Add a test for it.',
    ),
  ],
  error: null,
  add: () => Promise.resolve(undefined),
  edit: () => Promise.resolve(undefined),
  remove: () => Promise.resolve(undefined),
  setStatus: () => Promise.resolve(undefined),
  send: () => Promise.resolve(undefined),
  sending: 'idle',
  cancelWaiting: () => undefined,
};

const meta = {
  title: 'Chats/ChangesReviewDialog',
  component: ChangesReviewDialog,
  args: {
    open: true,
    folder: FOLDER,
    startSha: 'a'.repeat(40),
    baseSha: 'b'.repeat(40),
    threadId: 'run-1',
    changes: FILES,
    truncated: false,
    unavailableReason: null,
    error: null,
    loading: false,
    upstreamBase: null,
    review: REVIEW,
    onRefresh: () => undefined,
    onClose: () => undefined,
  },
  decorators: [
    (story) => (
      <ThreadUiMemoryContext.Provider value="story-thread">
        {story()}
      </ThreadUiMemoryContext.Provider>
    ),
  ],
} satisfies Meta<typeof ChangesReviewDialog>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Three changed files, two draft comments on the first: the review screen as the thread's changes chip opens it. */
export const TwoDraftComments: Story = {};
