import type { Meta, StoryObj } from '@storybook/react-vite';

import type { ShellRun } from './shell-activity';
import { ShellRows } from './shell-list';

const ago = (ms: number): string => new Date(Date.now() - ms).toISOString();

function shell(
  over: Partial<ShellRun> & Pick<ShellRun, 'id' | 'command'>,
): ShellRun {
  return {
    description: null,
    background: true,
    handle: null,
    status: 'running',
    exitCode: null,
    startedAt: ago(12 * 60_000),
    launchSeq: null,
    trackedSeq: null,
    agentId: null,
    callId: null,
    ...over,
  };
}

const SHELLS: ShellRun[] = [
  shell({ id: 'sh-1', command: 'pnpm dev', startedAt: ago(12 * 60_000) }),
  shell({
    id: 'sh-2',
    command: 'pnpm test payments --watch',
    startedAt: ago(4 * 60_000),
  }),
  shell({
    id: 'sh-3',
    command: 'pnpm lint',
    status: 'failed',
    exitCode: 1,
    background: false,
    startedAt: ago(4_000),
  }),
];

const meta = {
  title: 'Chats/ShellRows',
  component: ShellRows,
  args: {
    shells: SHELLS,
    onOpen: () => undefined,
    onKill: () => undefined,
  },
  parameters: { layout: 'padded' },
} satisfies Meta<typeof ShellRows>;

export default meta;
type Story = StoryObj<typeof meta>;

export const BackgroundCommands: Story = {};

export const NoStop: Story = {
  args: { onKill: undefined },
};
