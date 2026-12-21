import type { Meta, StoryObj } from '@storybook/react-vite';

import type { ShellRun } from './shell-activity';
import { ShellOutputDialog } from './shell-output-dialog';

const STARTED = new Date(Date.now() - 12 * 60_000).toISOString();

const DEV_SERVER: ShellRun = {
  id: 'call-dev',
  command: 'pnpm dev',
  description: null,
  background: true,
  handle: 'shell-4411',
  status: 'running',
  exitCode: null,
  startedAt: STARTED,
  launchSeq: 40,
  trackedSeq: null,
  agentId: null,
  callId: null,
};

const OUTPUT = [
  'VITE v7.2.1  ready in 412 ms',
  '  ➜  Local:   http://localhost:3000/',
  '  ➜  Network: use --host to expose',
  '15:41:02 [vite] hmr update /src/auth/redirect.ts',
].join('\n');

function read(
  text: string,
  unavailableReason: string | null = null,
): Promise<{
  text: string;
  truncated: boolean;
  unavailableReason: string | null;
}> {
  return Promise.resolve({ text, truncated: false, unavailableReason });
}

const meta = {
  title: 'Chats/ShellOutputDialog',
  component: ShellOutputDialog,
  decorators: [(story) => <div className="h-[360px]">{story()}</div>],
  args: {
    shell: DEV_SERVER,
    onClose: () => undefined,
    load: () => read(OUTPUT),
    onStop: () => Promise.resolve(null),
  },
} satisfies Meta<typeof ShellOutputDialog>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Running: Story = {};

export const Finished: Story = {
  args: {
    shell: {
      ...DEV_SERVER,
      status: 'completed',
      exitCode: 0,
    },
  },
};

export const Unavailable: Story = {
  args: {
    load: () => read('', 'The output file is gone.'),
  },
};
