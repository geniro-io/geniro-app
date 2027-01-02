import type { Meta, StoryObj } from '@storybook/react-vite';
import { fn } from 'storybook/test';

import { stubThreadContextReader } from '../__fixtures__/thread-context-reader';
import {
  bareThreadIdentity,
  type ThreadIdentity,
} from '../components/thread-head';
import { CardLayoutProvider } from '../components/transcript-card';
import { ApprovalCard } from './approval-card';
import { THREAD_QUESTION_CARD } from './geniro-tool';
import type { PublishedArtifact } from './published-artifact';
import type { QuestionAttachmentSet } from './question-attachments-payload';
import {
  type ThreadContextReader,
  ThreadContextReaderContext,
} from './thread-question-context';
import { ThreadIdentityContext, ThreadOpenContext } from './thread-title';

const IDENTITIES = new Map<string, ThreadIdentity>([
  [
    'thread-1',
    {
      ...bareThreadIdentity('CI-1235: PDF previews don’t open in Safari 17'),
      face: { kind: 'agent', icon: 'terminal', name: 'claude' },
      status: { attention: 'question', text: 'Question for you' },
      agentLabel: 'claude',
      pullRequest: { number: 212, state: 'draft', url: null },
      project: 'Web',
      projectColor: 'teal',
    },
  ],
]);

const RELAY = {
  threadRunId: 'thread-1',
  handle: 't3',
  threadTitle: 'CI-1235: PDF previews don’t open in Safari 17',
  toolName: 'AskUserQuestion',
  input: {},
  questions: [
    {
      question: 'Should the fallback viewer ship behind a flag?',
      header: 'Flag',
      options: [
        { label: 'Behind a flag', description: 'off until QA signs off' },
        { label: 'On for everyone', description: 'ship it straight away' },
      ],
      multiSelect: false,
    },
  ],
};

const READER: ThreadContextReader['read'] = () =>
  Promise.resolve([
    { seq: 3, role: 'user', text: 'Clear the billing cache before the deploy' },
    {
      seq: 4,
      role: 'assistant',
      text: 'Two caches could be meant: Redis and the local copy.',
    },
  ]);

const PAGES: PublishedArtifact[] = [
  {
    artifactId: 'safari-plan',
    version: 3,
    title:
      'Plan — serve PDF previews through the fallback viewer in Safari 17 and later',
    summary: null,
    key: 'p'.repeat(64),
  },
  {
    artifactId: 'safari-acceptance',
    version: 1,
    title: 'Acceptance report',
    summary: null,
    key: 'a'.repeat(64),
  },
];

const ATTACHED: QuestionAttachmentSet = {
  attachments: PAGES.map((page) => ({
    kind: 'artifact' as const,
    artifactId: page.artifactId,
    title: page.title,
    version: page.version,
  })),
};

const PAGE_HTML = `data:text/html;charset=utf-8,${encodeURIComponent(
  '<!doctype html><body style="margin:0;padding:8px;font:14px system-ui;color:#222">The plan the thread published.</body>',
)}`;

const meta = {
  title: 'Chats/ThreadQuestionCard',
  component: ApprovalCard,
  args: {
    toolName: THREAD_QUESTION_CARD,
    input: RELAY,
    requestId: 'relay-1',
    verdict: true,
    answer: 'Behind a flag',
    onRespond: fn(),
  },
  decorators: [
    (story) => (
      <div className="w-full max-w-[560px] bg-background p-4">
        <ThreadContextReaderContext.Provider
          value={stubThreadContextReader(READER, {
            artifacts: () => Promise.resolve(PAGES),
            artifactUrl: () => () => PAGE_HTML,
          })}>
          <ThreadIdentityContext.Provider value={IDENTITIES}>
            <ThreadOpenContext.Provider value={fn()}>
              {story()}
            </ThreadOpenContext.Provider>
          </ThreadIdentityContext.Provider>
        </ThreadContextReaderContext.Provider>
      </div>
    ),
  ],
} satisfies Meta<typeof ApprovalCard>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Answered: Story = {};

export const Skipped: Story = { args: { verdict: false, answer: null } };

export const NotDelivered: Story = { args: { outcome: 'not-delivered' } };

export const WaitingForTheThread: Story = { args: { outcome: 'waiting' } };

export const Unconfirmed: Story = { args: { outcome: 'unconfirmed' } };

export const NotSent: Story = { args: { outcome: 'not-sent' } };

const OPEN = { verdict: null, answer: null } as const;

/** Closed with no answer: two lines that open onto the whole question. */
export const Closed: Story = { args: { ...OPEN, expired: true } };

export const UnknownThread: Story = {
  args: { input: { ...RELAY, threadRunId: 'thread-unknown' } },
};

const docked: Story['decorators'] = [
  (story) => <CardLayoutProvider value="docked">{story()}</CardLayoutProvider>,
];

/** Pinned above the manager's composer: one line naming the thread, its messages an icon there, then the question. */
export const DockedQuestion: Story = { decorators: docked, args: OPEN };

const ASKED_BACK = {
  ...RELAY,
  askedBack: {
    words: 'Wait, what is a flag here? Explain it with an example.',
    reply:
      'A flag is a switch in Settings. With it, only people who turn it on get the new viewer; everybody else keeps the old one.\n\nExample: Anna turns it on and opens a PDF in the new viewer. Ben does not, and nothing changes for him.',
    requestId: 'request-0',
  },
};

/** The question back again after the user answered it with one of their own: what they asked, the answer to it, then the same options. */
export const DockedAskedBack: Story = {
  decorators: docked,
  args: { ...OPEN, input: ASKED_BACK },
};

/** The card that was answered with a question, once the question came back. */
export const AskedInstead: Story = {
  args: { askedInstead: true, answer: ASKED_BACK.askedBack.words },
};

/** A relayed permission pinned above the composer: the thread line, then the command and its Approve and Deny. */
export const DockedPermission: Story = {
  decorators: docked,
  args: {
    ...OPEN,
    input: {
      ...RELAY,
      toolName: 'Bash',
      input: { command: 'pnpm --filter @geniro/ui test:unit src/renderer' },
      questions: undefined,
    },
  },
};

/** A relayed plan pinned above the composer: the thread line, then the plan card with its own header and steps. */
export const DockedPlan: Story = {
  decorators: docked,
  args: {
    ...OPEN,
    input: {
      ...RELAY,
      toolName: 'propose_plan',
      input: {
        title: 'Serve PDF previews through the fallback viewer',
        steps: [
          {
            title: 'Detect Safari 17',
            detail: 'Read the version once, on the preview route.',
          },
          {
            title: 'Open the fallback viewer',
            detail: 'Behind the flag until QA signs off.',
          },
          { title: 'Add a test for the redirect', detail: null },
        ],
      },
      questions: undefined,
    },
  },
};

/** Pages the question attached, under its two lines. */
export const WithPages: Story = {
  args: { input: { ...RELAY, attachments: ATTACHED.attachments } },
};

/** Pinned above the composer with its pages: the page cards stand under the one-line thread head. */
export const DockedWithPages: Story = {
  decorators: docked,
  args: { ...OPEN, input: { ...RELAY, attachments: ATTACHED.attachments } },
};
