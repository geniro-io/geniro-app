import type { Meta, StoryObj } from '@storybook/react-vite';

import { ThreadUnarchiveContext } from '../components/thread-archive';
import type { ThreadIdentity } from '../components/thread-head';
import { ThreadArchivedContext } from './thread-done-context';
import { ThreadEventCard, ThreadEventRow } from './thread-event-card';
import { ThreadIdentityContext, ThreadOpenContext } from './thread-title';

const PEOPLE = [
  { key: 'lead', name: 'Lead' },
  { key: 'senior', name: 'Senior Engineer' },
  { key: 'qa', name: 'QA' },
];

const IDENTITIES = new Map<string, ThreadIdentity>([
  [
    'r-ncdex',
    {
      title: 'NCDEX_IND: add agro commodities',
      workplace: null,
      face: { kind: 'agent', icon: 'terminal', name: 'claude' },
      pullRequest: {
        number: 146,
        state: 'open',
        url: 'https://github.com/acme/app/pull/146',
      },
      status: { attention: 'working', text: 'Working' },
      agentLabel: 'claude',
      isTeam: false,
      boardCard: {
        identifier: 'PRI-10',
        title: 'Agro commodities',
        status: 'in_progress',
      },
      project: 'PriceField',
      projectColor: 'orange',
    },
  ],
  [
    'r-elves',
    {
      title: 'Stage 5 — the Elves batch',
      workplace: null,
      face: { kind: 'team', people: PEOPLE, total: 5 },
      pullRequest: null,
      status: { attention: 'question', text: 'Waiting on you' },
      agentLabel: 'Dev Team',
      isTeam: true,
      boardCard: null,
      project: 'HoAE',
      projectColor: 'indigo',
    },
  ],
  [
    'r-manager',
    {
      title: 'Manager',
      workplace: null,
      face: { kind: 'manager' },
      pullRequest: null,
      status: { attention: 'quiet', text: 'Idle' },
      agentLabel: 'claude',
      isTeam: false,
      boardCard: null,
      project: null,
      projectColor: null,
    },
  ],
]);

const meta = {
  title: 'Chats/ThreadEventCard',
  component: ThreadEventCard,
  args: {
    kind: 'sent',
    runId: 'r-ncdex',
    title: 'NCDEX_IND',
  },
  decorators: [
    (story) => (
      <div className="w-[560px] bg-background p-3 text-foreground">
        <ThreadOpenContext.Provider value={() => {}}>
          <ThreadIdentityContext.Provider value={IDENTITIES}>
            {story()}
          </ThreadIdentityContext.Provider>
        </ThreadOpenContext.Provider>
      </div>
    ),
  ],
} satisfies Meta<typeof ThreadEventCard>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Sent: Story = {
  args: {
    kind: 'sent',
    text: 'The user decided: leave the source inactive and cancel this task. Close the PR with a comment and move the card to done.',
    outcome: 'Started a turn there',
  },
};

export const Received: Story = {
  args: {
    kind: 'received',
    runId: 'r-elves',
    title: 'Stage 5',
    member: 'Senior Engineer',
    text: 'Stalls approved and your answer recorded. Three stalls are being finished: form, textures, the market sign.',
  },
};

export const LongMarkdownReply: Story = {
  args: {
    kind: 'received',
    runId: 'r-elves',
    title: 'Stage 5',
    text: [
      '## Stage 5 — review of the Elves batch',
      '',
      'The batch is **staged** and every check has run:',
      '',
      '1. Textures: 42 of 42 converted.',
      '2. Stalls: form, textures and the market sign are finished.',
      '3. Pathing: two NPCs still clip the fountain.',
      '',
      '```ts',
      'const report = await batch.verify({ stage: 5, strict: true });',
      '```',
      '',
      '| Check | Result |',
      '| --- | --- |',
      '| Textures | passed |',
      '| Pathing | 2 failures |',
      '',
      'Tell me if you want the NPC fix in this batch or the next one.',
    ].join('\n'),
  },
};

export const Woken: Story = {
  args: { kind: 'woken', runId: 'r-elves', title: 'Stage 5' },
};

export const FromTheManager: Story = {
  args: {
    kind: 'received',
    runId: 'r-manager',
    title: 'Command center manager',
    text: 'The user decided: leave the source inactive and cancel this task. Keep the PR open for review.',
  },
};

export const Done: Story = {
  args: {
    kind: 'done',
    handle: 't22',
    pullRequest: 146,
    text: 'PRI-10 cancelled. Key attempts stopped, PR #146 closed unmerged with a comment, the board card moved to done.',
  },
};

export const DoneDismissed: Story = {
  args: Done.args,
  play: async ({ canvasElement }) => {
    canvasElement
      .querySelector<HTMLButtonElement>('[data-slot="thread-event-dismiss"]')
      ?.click();
  },
};

export const DoneArchived: Story = {
  args: Done.args,
  decorators: [
    (story) => (
      <ThreadArchivedContext.Provider
        value={
          new Map([
            [
              'r-ncdex',
              {
                archivedAt: '2026-11-20T10:00:00Z',
                title: 'Nightly codex run',
              },
            ],
          ])
        }>
        <ThreadUnarchiveContext.Provider value={() => () => {}}>
          {story()}
        </ThreadUnarchiveContext.Provider>
      </ThreadArchivedContext.Provider>
    ),
  ],
};

/** What a chat still at work answered a Reply sent from the manager's chat. */
export const AnswerToAReply: Story = {
  render: () => (
    <ThreadEventRow
      at="2026-11-06T15:52:00.000Z"
      row={{
        kind: 'replied',
        replied: {
          runId: 'r-ncdex',
          title: 'NCDEX_IND',
          handle: 't7',
          text: 'Pathing. Two NPCs clip the fountain; an agent is on it and I answer again when it reports.',
          inReplyTo: {
            text: 'Which of the two checks is still open?',
            at: '2026-11-06T15:50:00.000Z',
          },
        },
      }}
    />
  ),
};

export const UnknownThread: Story = {
  args: {
    kind: 'received',
    runId: 'r-unknown',
    title: 'A thread this view does not know',
    text: 'Drawn neutral: no project colour, the title the row recorded.',
  },
};

/** A message from another thread inside the transcript: one quiet line. */
export const ReceivedAsLine: Story = {
  decorators: [(story) => <div className="w-[640px]">{story()}</div>],
  render: () => (
    <ThreadEventRow
      at="2026-11-06T15:52:00.000Z"
      row={{
        kind: 'received',
        messages: [
          {
            id: 'm1',
            fromRunId: 'r-billing',
            fromTitle: 'Migrate billing webhooks to v2',
            fromMember: null,
            text: 'the signature column is live on staging',
            inReplyTo: null,
          },
        ],
      }}
    />
  ),
};
