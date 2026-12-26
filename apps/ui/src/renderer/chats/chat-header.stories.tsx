import type { Meta, StoryObj } from '@storybook/react-vite';
import { RotateCw } from 'lucide-react';

import { Button } from '../components/ui/button';
import { agentStanding } from './agent-standing';
import { ChatHeader, type HeaderMember } from './chat-header';
import type { ProofCount } from './goal-state';
import { WaitingStatus } from './waiting-status';

const hoursAgo = (hours: number): string =>
  new Date(Date.now() - hours * 3_600_000).toISOString();

const TEAM: HeaderMember[] = [
  {
    id: 'mira',
    name: 'Mira',
    colorIndex: 0,
    standing: agentStanding({ status: 'running' }),
    lead: true,
    called: false,
  },
  {
    id: 'tess',
    name: 'Tess',
    colorIndex: 2,
    standing: agentStanding({ status: 'running' }),
    lead: false,
    called: true,
  },
  {
    id: 'kenji',
    name: 'Kenji',
    colorIndex: 1,
    standing: agentStanding({ status: 'completed' }),
    lead: false,
    called: true,
  },
];

const meta = {
  title: 'Chats/ChatHeader',
  component: ChatHeader,
  args: {
    label: 'Checkout: retry failed payments',
    status: 'running',
    lastActivityAt: hoursAgo(0),
    workedMs: 8_040_000,
    turnCount: 3,
    costUsd: 18.4,
    estimatedCostUsd: 18.4,
    costedTurns: 3,
    project: { name: 'Atlas' },
    projectColor: 'blue',
    branch: 'main',
    members: TEAM,
    onOpenAgents: () => undefined,
    changesCount: 3,
    onOpenChanges: () => undefined,
    onToggleBrowser: () => undefined,
    onToggleTerminal: () => undefined,
    onTogglePanel: () => undefined,
    onSearch: () => undefined,
    onTimeline: () => undefined,
    onWaterfall: () => undefined,
    onProcesses: () => undefined,
    onNotes: () => undefined,
    notesCount: '12 of 40',
    onExport: () => undefined,
    onAnalyze: () => undefined,
    onReflect: () => undefined,
    onRename: () => undefined,
    onArchive: () => undefined,
    fixPullRequests: { on: true, disabled: false, toggle: () => undefined },
    onOpenProgress: () => undefined,
    progressSummary: '5 of 8 goals',
  },
  decorators: [
    (story) => (
      <div className="w-full max-w-[936px] bg-background text-foreground">
        {story()}
      </div>
    ),
  ],
} satisfies Meta<typeof ChatHeader>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Desktop, a team thread running: where, the readout, the faces and the panel buttons. */
export const Running: Story = {};

const PROOFS: ProofCount[] = [
  { proven: 0, counted: 4, state: 'unproven', line: '4 not checked' },
  { proven: 3, counted: 4, state: 'checking', line: '1 checking' },
  { proven: 3, counted: 4, state: 'failed', line: '1 failed' },
  { proven: 1, counted: 4, state: 'stale', line: '3 out of date' },
  { proven: 3, counted: 4, state: 'waiting', line: '1 waiting for you' },
  { proven: 4, counted: 4, state: 'proven', line: 'All checks passed' },
];

/** A thread whose goals carry checks: the count beside the status. */
export const GoalProofs: Story = {
  render: (args) => (
    <div className="flex flex-col gap-2">
      {PROOFS.map((proof) => (
        <ChatHeader key={proof.state} {...args} proof={proof} />
      ))}
      <div className="w-[576px] max-w-full">
        <ChatHeader {...args} proof={PROOFS[2]} />
      </div>
    </div>
  ),
};

export const GoalProofsDark: Story = {
  globals: { theme: 'dark' },
  render: GoalProofs.render,
};

/** The menu open: the thread actions, Thread notes with its count, Rename and Archive. */
export const MenuOpen: Story = {
  play: async ({ canvasElement }) => {
    canvasElement
      .querySelector<HTMLButtonElement>('[data-slot="chat-header-menu"]')
      ?.click();
  },
};

/** Every header state of the reference, one row each. */
export const States: Story = {
  render: (args) => (
    <div className="flex flex-col">
      <ChatHeader {...args} />
      <ChatHeader
        {...args}
        label="Fix the login redirect loop"
        status="needs-input"
        awaiting="question"
        members={[]}
        project={null}
        cwd="/Users/me/atlas-web"
        branch="main"
        workedMs={360_000}
        costUsd={0.42}
        estimatedCostUsd={null}
        lastActivityAt={hoursAgo(0)}
      />
      <ChatHeader
        {...args}
        label="Flaky e2e on Safari"
        status="failed"
        members={[]}
        project={null}
        cwd="/Users/me/geniro-app"
        branch="main"
        workedMs={2_460_000}
        costUsd={3.1}
        estimatedCostUsd={null}
        lastActivityAt={hoursAgo(1)}
      />
      <ChatHeader
        {...args}
        label="Refactor the crawler queue"
        status="completed"
        members={[]}
        project={null}
        cwd="/Users/me/atlas-web"
        branch="main"
        lastActivityAt={hoursAgo(3)}
        workedMs={3_720_000}
        costUsd={7.85}
        estimatedCostUsd={null}
      />
      <ChatHeader
        {...args}
        label="Seed data for the demo stand"
        status="held"
        waits={{ commands: 2 }}
        members={[]}
        project={null}
        cwd="/Users/me/geniro-app"
        branch="main"
        lastActivityAt={hoursAgo(0)}
        workedMs={720_000}
        costUsd={0.9}
        estimatedCostUsd={null}
      />
      <ChatHeader
        {...args}
        label="Spike: queue per tenant"
        status="completed"
        archived
        members={[]}
        onUnarchive={() => undefined}
        lastActivityAt={hoursAgo(5)}
        workedMs={1_080_000}
        costUsd={1.2}
        estimatedCostUsd={null}
      />
      <ChatHeader
        {...args}
        label="Checkout: retry failed payments"
        status="completed"
        systemKind="Analysis"
        systemSource={{
          prefix: 'Thread',
          label: 'Checkout: retry failed payments',
          action: 'Open the thread',
          onOpen: () => undefined,
        }}
        members={[]}
        changesCount={null}
        lastActivityAt={hoursAgo(1)}
        actions={
          <Button type="button" variant="secondary">
            <RotateCw aria-hidden="true" />
            New analysis
          </Button>
        }
      />
    </div>
  ),
};

/** A system chat's header as its width runs out: the badge goes first, then the title side whole, while the chip and the action keep their words. */
export const SystemRunsOutOfRoom: Story = {
  render: (args) => (
    <div className="flex flex-col gap-[16px]">
      {[936, 640, 356].map((width) => (
        <div key={width} style={{ width }}>
          <ChatHeader
            {...args}
            label="Analysis: Release notes team"
            status="completed"
            systemKind="Team analysis"
            systemSource={{
              prefix: 'Team',
              label: 'Release notes team',
              action: 'Open the team',
              onOpen: () => undefined,
            }}
            members={[]}
            changesCount={null}
            lastActivityAt={hoursAgo(1)}
            actions={
              <Button type="button" variant="ghost" size="sm">
                <RotateCw aria-hidden="true" />
                New analysis
              </Button>
            }
          />
        </div>
      ))}
    </div>
  ),
};

/** Under 640px of its own width: where and the readout move into the menu. */
export const Narrow: Story = {
  decorators: [(story) => <div className="w-[560px]">{story()}</div>],
};

/** Tablet: the chat list is collapsed, so a toggle sits at the far left. */
export const TabletListCollapsed: Story = {
  args: { onShowList: () => undefined },
  decorators: [(story) => <div className="w-[834px]">{story()}</div>],
};

/** Phone: a back chevron, the title over a status sub-line, the faces and one menu. Open it in an iframe 390px wide. */
export const Phone: Story = {
  args: { onBack: () => undefined },
  decorators: [(story) => <div className="w-full">{story()}</div>],
};

const PHONE_STATES: Partial<React.ComponentProps<typeof ChatHeader>>[] = [
  { status: 'running' },
  { status: 'running', waits: { subagents: 2 } },
  { status: 'running', waits: { waitsFor: 'sub-agents' } },
  { status: 'needs-input', awaiting: 'question' },
  { status: 'needs-input', awaiting: 'approval' },
  { status: 'needs-input', awaiting: 'continue' },
  { status: 'held', waits: { commands: 1 } },
  { status: 'held', waits: { commands: 12 } },
  { status: 'monitoring', waits: { monitors: 1 } },
  { status: 'monitoring', waits: { monitors: 3 } },
  { status: 'held', waits: { waitsFor: 'agents' } },
  { status: 'held', waits: { waitsFor: 'usage-limit' } },
  { status: 'held', waits: { scripts: ['ask_user_question'] } },
  { status: 'held', waits: { scripts: ['call_agent', 'browser_open'] } },
  { status: 'held', waits: { scripts: ['goals'] } },
  { status: 'held' },
  { status: 'completed' },
  { status: 'failed' },
  { status: 'cancelled' },
  { status: 'monitor-stopped' },
  { status: 'pending' },
  { status: 'queued' },
  { status: 'stalled' },
  { status: 'untracked' },
  { status: 'completed', deciding: true },
  { status: 'completed', awaitingReply: true },
  { status: 'running', deciding: true },
  { status: 'held', waits: { commands: 1 }, deciding: true },
  { status: 'held', waits: { commands: 12 }, deciding: true },
  { status: 'monitoring', waits: { monitors: 1 }, deciding: true },
  { status: 'running', workplace: 'worktree' },
  { status: 'held', waits: { commands: 1 }, workplace: 'checkout' },
  { status: 'running', proof: PROOFS[1] },
  { status: 'held', waits: { commands: 1 }, proof: PROOFS[1] },
  { status: 'completed', archived: true, onUnarchive: () => undefined },
  { status: 'completed', systemKind: 'Analysis' },
];
const PHONE_CREW: HeaderMember[] = [
  ...TEAM,
  { ...TEAM[2]!, id: 'ola', name: 'Ola', colorIndex: 3 },
  { ...TEAM[2]!, id: 'ravi', name: 'Ravi', colorIndex: 4 },
];

/** Phone, worst case: every state worked for 9h 59m 59s, five members and a two-digit waiting count. Open it in an iframe under 640px wide. */
export const PhoneStates: Story = {
  args: {
    onBack: () => undefined,
    workedMs: 35_999_000,
    members: PHONE_CREW,
    waiting: (
      <WaitingStatus
        compact
        readings={Array.from({ length: 12 }, (_, index) => ({
          runId: `waits-${index}`,
          state: 'unseen' as const,
          since: hoursAgo(1),
        }))}
        onJump={() => undefined}
      />
    ),
  },
  decorators: [(story) => <div className="w-[360px]">{story()}</div>],
  render: (args) => (
    <div className="flex flex-col">
      {PHONE_STATES.map((state, index) => (
        <ChatHeader key={index} {...args} {...state} />
      ))}
    </div>
  ),
};

export const PhoneStatesDark: Story = {
  ...PhoneStates,
  globals: { theme: 'dark' },
};

/** Phone actions sheet, opened from the menu button. */
export const PhoneActionsSheet: Story = {
  args: { onBack: () => undefined },
  decorators: [(story) => <div className="w-full">{story()}</div>],
  play: async ({ canvasElement }) => {
    canvasElement
      .querySelector<HTMLButtonElement>('[data-slot="chat-header-menu"]')
      ?.click();
  },
};
