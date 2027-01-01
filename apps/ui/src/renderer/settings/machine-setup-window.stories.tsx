import type { Meta, StoryObj } from '@storybook/react-vite';

import { PUBLISHED_IDENTITIES } from '../__fixtures__/agent-identities';
import { AgentIdentityContext } from '../agent-identity';
import {
  agentRow,
  githubRow,
  gitlabRow,
  setupOf,
  step,
  steps,
} from './machine-setup/__fixtures__/setup-rows';
import { SetupWindow } from './machine-setup-window';

const NAME = 'dev-server';
const soon = (): string => new Date(Date.now() + 171_000).toISOString();
const PAGE = 'http://127.0.0.1:1455/start/0';
const WORK = 'git.acme.dev';
const NOBODY = [
  agentRow('claude'),
  agentRow('codex'),
  agentRow('cursor-agent'),
  agentRow('grok'),
  githubRow(),
  gitlabRow(),
];

const meta = {
  title: 'Settings/Machine setup',
  component: SetupWindow,
  args: {
    machine: { name: NAME, status: 'ready', problem: null, fix: null },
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
    <AgentIdentityContext.Provider value={PUBLISHED_IDENTITIES}>
      <div className="h-[700px]">
        <SetupWindow {...args} />
      </div>
    </AgentIdentityContext.Provider>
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
/** The vendor's refusal under the line of Codex, and the other way in beside Try again. */
export const Refused: Story = {
  args: {
    setup: setupOf([
      ...steps(5),
      agentRow('claude', { standing: 'in' }),
      agentRow('codex', {
        problem:
          'OpenAI refused this account twice: 400 (invalid_grant). It may need a Plus or Pro plan.',
      }),
      agentRow('cursor-agent'),
      agentRow('grok'),
      githubRow(),
    ]),
  },
};
/** The account may never sign in this way, so the other one is all its line offers. */
export const NotAllowed: Story = {
  args: {
    setup: setupOf([
      ...steps(5),
      agentRow('claude', { standing: 'in' }),
      agentRow(
        'codex',
        {
          problem:
            'OpenAI does not let this ChatGPT account be used this way. Sign in to Codex on each server instead.',
        },
        { actions: [{ kind: 'sign-in', label: 'Sign in' }] },
      ),
      agentRow('cursor-agent'),
      agentRow('grok'),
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
/** A code of each host of the code, typed on that host's own page. */
export const HostByCode: Story = {
  args: {
    setup: setupOf([
      ...steps(4),
      agentRow('claude'),
      agentRow('codex'),
      githubRow({
        standing: 'code',
        from: null,
        code: {
          host: 'github.com',
          code: 'WDJB-MJHT',
          url: 'https://github.com/login/device',
          minutes: 15,
        },
      }),
      gitlabRow(
        {
          standing: 'code',
          from: null,
          code: {
            host: WORK,
            code: 'KQ7M-2XTD',
            url: `https://${WORK}/oauth/device`,
            minutes: 5,
          },
        },
        { state: 'working', actions: [{ kind: 'cancel', label: 'Cancel' }] },
      ),
    ]),
  },
};
export const HostsOffered: Story = {
  args: {
    setup: setupOf([
      ...steps(5),
      agentRow('codex', { standing: 'in' }),
      githubRow(
        { standing: 'off', from: null },
        { state: 'optional', actions: [{ kind: 'grant', label: 'Sign in' }] },
      ),
      gitlabRow(
        {
          standing: 'off',
          from: null,
          hosts: [
            {
              host: WORK,
              state: 'code',
              from: null,
              why: `${WORK} needs a sign-in of its own on each server.`,
            },
          ],
        },
        { state: 'optional' },
      ),
    ]),
  },
};
/** Of several GitLab servers one is not signed in to. */
export const GitlabInPart: Story = {
  args: {
    setup: setupOf([
      ...steps(5),
      agentRow('codex', { standing: 'in' }),
      githubRow(),
      gitlabRow(
        {
          hosts: [
            { host: 'gitlab.com', state: 'in', from: 'this-mac', why: null },
            {
              host: WORK,
              state: 'failed',
              from: null,
              why: `${WORK} does not answer from this server.`,
            },
          ],
        },
        {
          state: 'needs-you',
          actions: [{ kind: 'retry', label: 'Try again' }],
        },
      ),
    ]),
  },
};
export const GitlabOfSeveral: Story = {
  args: {
    setup: setupOf([
      ...steps(5),
      agentRow('codex', { standing: 'in' }),
      githubRow({ standing: 'giving', from: null }),
      gitlabRow({
        hosts: [
          { host: 'gitlab.com', state: 'in', from: 'this-mac', why: null },
          { host: WORK, state: 'in', from: 'this-mac', why: null },
        ],
      }),
    ]),
  },
};
export const GitlabEnded: Story = {
  args: {
    setup: setupOf([
      ...steps(5),
      agentRow('codex', { standing: 'in' }),
      githubRow(
        { standing: 'ended', from: null },
        {
          state: 'needs-you',
          actions: [{ kind: 'grant', label: 'Sign in' }],
        },
      ),
      gitlabRow(
        {
          standing: 'ended',
          from: null,
          hosts: [
            {
              host: 'gitlab.com',
              state: 'ended',
              from: null,
              why: 'gitlab.com does not take the token of this server any more.',
            },
          ],
        },
        {
          state: 'needs-you',
          actions: [{ kind: 'retry', label: 'Try again' }],
        },
      ),
    ]),
  },
};
/** GitLab's own tool is on its way to the server, or did not get there. */
export const GlabOnItsWay: Story = {
  args: {
    setup: setupOf([
      ...steps(5),
      agentRow('codex', { standing: 'in' }),
      githubRow(),
      gitlabRow(
        { standing: 'giving', from: null },
        { state: 'working', note: 'Installing glab', actions: [] },
      ),
    ]),
  },
};
export const GlabNotThere: Story = {
  args: {
    setup: setupOf([
      ...steps(5),
      agentRow('codex', { standing: 'in' }),
      githubRow(),
      gitlabRow(
        {
          standing: 'absent',
          from: null,
          problem:
            'GitLab’s command-line tool was not installed: gitlab.com did not give it.',
        },
        {
          state: 'needs-you',
          note: 'GitLab’s command-line tool was not installed: gitlab.com did not give it.',
          actions: [{ kind: 'retry', label: 'Try again' }],
        },
      ),
    ]),
  },
};
export const Phone: Story = { args: { remote: true } };
export const PhoneLongName: Story = {
  args: {
    remote: true,
    machine: {
      name: 'Johannesburg replication server with a very long name',
      status: 'ready',
      problem: null,
      fix: null,
    },
  },
};
export const PhoneGitlabInPart: Story = {
  args: { ...GitlabInPart.args, remote: true },
};
export const PhoneHostByCode: Story = {
  args: { ...HostByCode.args, remote: true },
};
export const Silent: Story = {
  args: {
    machine: {
      name: 'A very long name of a server in the cellar',
      status: 'no-answer',
      problem: 'Geniro is not running on this machine. Run this there:',
      fix: 'sudo systemctl start geniro',
    },
  },
};
