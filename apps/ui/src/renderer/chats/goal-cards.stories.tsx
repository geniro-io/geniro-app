import type { Meta, StoryObj } from '@storybook/react-vite';

import { CardLayoutProvider } from '../components/transcript-card';
import { ApprovalCard } from './approval-card';

const CHECK_COMMAND = {
  goalId: 'g2',
  goalText: 'One charge per order under retries',
  command: 'pnpm test:e2e retry-charge',
  folder: '/Users/me/atlas-web',
  timeoutMinutes: 10,
};

const CHECK = { commands: [CHECK_COMMAND] };

const TWO_CHECKS = {
  commands: [
    CHECK_COMMAND,
    {
      goalId: 'g3',
      goalText: 'Types and lint are clean',
      command: 'pnpm check-types && pnpm lint',
      folder: '/Users/me/atlas-web/packages/payments',
      timeoutMinutes: 20,
    },
  ],
};

const side = (text: string, command: string | null) => ({
  text,
  check:
    command === null
      ? null
      : { command, folder: '/Users/me/atlas-web', timeoutMinutes: 10 },
});

const at = new Date();
at.setHours(15, 42, 0, 0);

const FAILED_CHANGE = {
  goalId: 'g2',
  kind: 'change',
  why: 'failed',
  failedAt: at.toISOString(),
  failedExitCode: 1,
  before: side(
    'One charge per order under retries',
    'pnpm test:e2e retry-charge',
  ),
  after: side(
    'One charge per order under retries',
    'pnpm test:unit retry-charge',
  ),
  reason: null,
  clearsMark: false,
};

const DROP = {
  goalId: 'g5',
  kind: 'drop',
  why: 'requested',
  failedAt: null,
  failedExitCode: null,
  before: side('Refund emails go out once', 'pnpm test:e2e refund-email'),
  after: null,
  reason: 'The refund emails moved to another task.',
  clearsMark: false,
};

const TYPED = {
  goalId: 'g1',
  kind: 'change',
  why: 'typed',
  failedAt: null,
  failedExitCode: null,
  before: side('All payment tests pass', 'pnpm --filter payments test:unit'),
  after: side(
    'Payment tests pass, except the flaky refund suite',
    'pnpm --filter payments test:unit --exclude refund',
  ),
  reason: null,
  clearsMark: true,
};

const CONFIRMS = {
  goalId: 'g6',
  kind: 'change',
  why: 'confirms',
  failedAt: null,
  failedExitCode: null,
  before: {
    text: 'The error page shows what went wrong',
    check: { kind: 'picture', command: '', folder: '', timeoutMinutes: 10 },
  },
  after: side('The error page shows what went wrong', 'pnpm test:e2e errors'),
  reason: 'There is no browser here to take a picture in.',
  clearsMark: false,
};

function Card({
  toolName,
  input,
  verdict = null,
  expired = false,
  layout = 'chat',
}: {
  toolName: string;
  input: unknown;
  verdict?: boolean | null;
  expired?: boolean;
  layout?: 'chat' | 'docked';
}): React.JSX.Element {
  return (
    <CardLayoutProvider value={layout}>
      <ApprovalCard
        toolName={toolName}
        input={input}
        requester="Mira"
        folder="/Users/me/atlas-web"
        verdict={verdict}
        verdictTime={verdict === null ? null : at.toISOString()}
        expired={expired}
        onRespond={() => undefined}
      />
    </CardLayoutProvider>
  );
}

function Column({
  children,
}: {
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <div className="flex w-[560px] max-w-full flex-col gap-4 bg-background p-4 text-foreground">
      {children}
    </div>
  );
}

const meta = {
  title: 'Chats/GoalCards',
  parameters: { layout: 'fullscreen' },
  component: Card,
  args: { toolName: 'goal_check', input: CHECK },
} satisfies Meta<typeof Card>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Permission: Story = {
  render: () => (
    <Column>
      <Card toolName="goal_check" input={CHECK} />
      <Card toolName="goal_check" input={TWO_CHECKS} />
    </Column>
  ),
};

export const PermissionDark: Story = {
  globals: { theme: 'dark' },
  render: Permission.render,
};

export const Change: Story = {
  render: () => (
    <Column>
      <Card toolName="goal_change" input={FAILED_CHANGE} />
      <Card toolName="goal_change" input={DROP} />
      <Card toolName="goal_change" input={TYPED} />
      <Card toolName="goal_change" input={CONFIRMS} />
    </Column>
  ),
};

export const ChangeDark: Story = {
  globals: { theme: 'dark' },
  render: Change.render,
};

export const Settled: Story = {
  render: () => (
    <Column>
      <Card toolName="goal_check" input={CHECK} verdict />
      <Card toolName="goal_check" input={CHECK} verdict={false} />
      <Card toolName="goal_change" input={FAILED_CHANGE} verdict={false} />
      <Card toolName="goal_change" input={DROP} verdict />
      <Card toolName="goal_check" input={CHECK} expired />
    </Column>
  ),
};

export const Docked: Story = {
  render: () => (
    <Column>
      <Card toolName="goal_change" input={FAILED_CHANGE} layout="docked" />
    </Column>
  ),
};
