import type { Meta, StoryObj } from '@storybook/react-vite';

import {
  agentRow,
  githubRow,
  setupOf,
  step,
  steps,
} from './machine-setup/__fixtures__/setup-rows';
import { SetupWindow } from './machine-setup-window';

const NAME = 'dev-server';
const soon = (): string => new Date(Date.now() + 171_000).toISOString();
const PAGE = 'http://127.0.0.1:1455/start/0';
const NOBODY = [
  agentRow('claude'),
  agentRow('codex'),
  agentRow('cursor-agent'),
  agentRow('grok'),
  githubRow(),
];

const meta = {
  title: 'Settings/Machine setup',
  component: SetupWindow,
  args: {
    machine: { name: NAME, status: 'ready', problem: null },
    setup: setupOf([...steps(2), ...NOBODY], true),
    remote: false,
    controls: {
      press: async () => undefined,
      giveCode: async () => undefined,
    },
    codeAccounts: null,
    onStartChat: () => undefined,
    onClose: () => undefined,
  },
  render: (args) => (
    <div className="h-[700px]">
      <SetupWindow {...args} />
    </div>
  ),
} satisfies Meta<typeof SetupWindow>;

export default meta;
type Story = StoryObj<typeof meta>;

export const JustAdded: Story = {};
export const TwoAtOnce: Story = {
  args: {
    setup: setupOf([
      ...steps(3),
      agentRow('claude', { standing: 'browser', until: soon() }),
      agentRow(
        'codex',
        { standing: 'browser', until: soon() },
        { page: PAGE, asksCode: true },
      ),
      agentRow('cursor-agent', { standing: 'unopened' }, { page: PAGE }),
      agentRow('grok', {
        problem: 'Nobody finished the sign-in in the browser within 5 minutes.',
      }),
      githubRow({ standing: 'off', from: null }),
    ]),
  },
};
export const ReadyWithoutClaude: Story = {
  args: {
    setup: setupOf([
      ...steps(5),
      agentRow('claude'),
      agentRow('codex', { standing: 'in' }),
      agentRow('cursor-agent'),
      agentRow('grok', { standing: 'in' }),
      githubRow(),
    ]),
  },
};
/** The one sign-in that ended is shown at once. */
export const Ended: Story = {
  args: {
    setup: setupOf([
      ...steps(5),
      agentRow('claude', { standing: 'ended' }),
      agentRow('codex', { standing: 'in' }),
      githubRow(),
    ]),
  },
};
export const Stopped: Story = {
  args: {
    setup: setupOf([
      ...steps(4).slice(0, 4),
      step('mcp-servers', 'MCP servers and keys', 'failed', {
        note: 'The server ran out of space.',
        stays: ['figma answers at 127.0.0.1, an address of this Mac’s own.'],
      }),
      agentRow('codex', { standing: 'in' }),
      agentRow('grok', {
        standing: 'absent',
        problem: 'Grok was not installed: no room on the disk',
      }),
      githubRow(
        { standing: 'absent', from: null },
        {
          note: 'GitHub CLI is not installed there, so private code and pull requests are out of reach.',
          fix: 'sudo apt-get install -y gh',
        },
      ),
    ]),
  },
};
export const Phone: Story = { args: { remote: true } };
export const Silent: Story = {
  args: {
    machine: {
      name: 'A very long name of a server in the cellar',
      status: 'no-answer',
      problem: null,
    },
  },
};
