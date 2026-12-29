// @vitest-environment jsdom
import { act, useEffect } from 'react';
import { expect, it } from 'vitest';

import type { GeniroApi } from '../../shared/contracts';
import { mountRoots } from '../__tests__/mount-into-document';
import { ReconnectContext } from '../components/use-retried-read';
import type { DaemonApis } from '../daemon-api';
import type { DaemonClient } from '../daemon-client';
import { AgentsApiContext } from './agents-api-context';
import { ShellOutputDialog } from './shell-output-dialog';
import { useAgentMcp } from './use-agent-mcp';
import { useAgentSkills } from './use-agent-skills';
import { useAgentVocabulary } from './use-agent-vocabulary';
import { useCallPages } from './use-call-pages';
import { useChatChanges } from './use-chat-changes';
import { useChatTimeline } from './use-chat-timeline';
import { useCommitReading } from './use-commit-list';
import { useModelPrice } from './use-model-price';
import { usePullRequestChanges } from './use-pull-request-changes';
import { useRunWaterfall } from './use-run-waterfall';
import { useRunWorkFolders } from './use-run-work-folders';
import { useThreadLessons } from './use-thread-lessons';
import { useThreadPullRequests } from './use-thread-pull-requests';
import { useWorktreeOrigin } from './use-worktree-origin';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const openRoot = mountRoots();

let online = false;
const answers =
  <T,>(value: T) =>
  (): Promise<T> =>
    online
      ? Promise.resolve(value)
      : Promise.reject(new TypeError('Failed to fetch'));

const chats = {
  readChatTimeline: answers({
    markers: [],
    partialReason: null,
    events: [],
    eventsPartialReason: null,
  }),
  readRunWaterfall: answers({ turns: [] }),
  readRunNamedPaths: answers({ named: ['/work/tree'] }),
  listRunItems: answers({ items: [], anchors: [] }),
} as unknown as DaemonApis['chats'];
const agents = {
  listAgentMcpServers: answers({
    servers: [{ name: 'docs' }],
    unavailableReason: null,
    interactiveOnlyNote: null,
    plugins: [],
    pending: false,
  }),
  listAgentSkills: answers([{ name: 'review', description: '' }]),
  getModelPrice: answers({ price: { inputPerMillion: 1 } }),
} as unknown as DaemonApis['agents'];
const lessons = {
  getThreadLessonsState: answers({ reflectionRunId: null, reflectable: true }),
} as unknown as DaemonApis['lessons'];
const apis = { chats, agents, lessons } as unknown as DaemonApis;

const REF = {
  owner: 'acme',
  repo: 'app',
  number: 7,
  url: 'https://github.com/acme/app/pull/7',
};
const RUNS = [{ pullRequests: [{ url: REF.url }] }] as never;
const REFS = [REF];
const SCOPES = [{ agent: 'claude' as const, configDir: null }];
const TARGETS = [{ kind: 'claude' as const, configDir: null }];
const COMMITS = { kind: 'folder' as const, folder: '/repo', baseSha: 'abc' };
const NO_CHANGES = {
  changes: [],
  truncated: false,
  unavailableReason: null,
  movedOffStart: false,
  upstreamBase: null,
  baseSha: 'abc',
  pullRequest: null,
};
const bridge: Partial<GeniroApi> = {
  listWorktrees: answers(['/work/tree']),
  getGitInfo: answers({ worktreeOf: '/repo' } as never),
  getChangesSince: answers(NO_CHANGES),
  getPullRequestsByRef: answers([
    { ref: REF, pullRequest: { title: 'Seven', state: 'open' } as never },
  ]),
  getPullRequestChanges: answers([
    { ref: REF, changes: [], truncated: false, unavailableReason: null },
  ]),
  listCommits: answers({
    commits: [],
    truncated: false,
    unavailableReason: null,
  }),
};
const models = answers(['opus']);
const shellOutput = answers({
  text: 'built',
  truncated: false,
  unavailableReason: null,
});

const READS: Record<string, () => boolean> = {
  'its timeline': () =>
    useChatTimeline(chats, 'r1', true, 0, 0, 0, 0, '').status === 'ready',
  'where the run went': () => {
    const { data, error } = useRunWaterfall(apis, 'r1', true);
    return data !== null && error === null;
  },
  'its lessons state': () =>
    useThreadLessons({
      lessonsApi: lessons,
      client: null,
      sourceRunId: 'r1',
      refreshKey: 0,
    }) === 'ready',
  'the folders its agents worked in, mid-turn': () =>
    useRunWorkFolders(chats, 'r1', '/repo', '2026-12-01T00:00:00Z', true)
      .folders.length === 1,
  'the repository of its worktree': () => useWorktreeOrigin('/tree') !== null,
  'its changes': () => {
    const { summary, error } = useChatChanges('/repo', 'abc');
    return summary !== null && error === null;
  },
  'its pull requests': () =>
    useThreadPullRequests(RUNS).byKey.get('acme/app#7')?.pullRequest?.title ===
    'Seven',
  'the files of a pull request': () => {
    const { byKey, failed } = usePullRequestChanges(REFS);
    return byKey.size === 1 && failed.size === 0;
  },
  'its commits': () => {
    const { commits, error } = useCommitReading(COMMITS, true);
    return commits !== null && error === null;
  },
  'its MCP servers': () =>
    [...useAgentMcp(agents, SCOPES, '/repo').byScope.values()].some(
      (listing) => listing.servers.length === 1,
    ),
  'its skills': () => useAgentSkills(agents, TARGETS, '/repo').length === 1,
  'its models': () => useAgentVocabulary('claude', models).items.length === 1,
  'the price of its model': () => useModelPrice('claude', 'opus') !== null,
  'the conversation of an opened call': () => {
    const { callConversations } = useCallPages({
      runIdRef: { current: 'r1' },
      api: chats,
      pageSizeRef: { current: 50 },
      commitRows: () => undefined,
    });
    const { load, stateOf } = callConversations;
    useEffect(() => load('call-1', false), [load]);
    const page = stateOf('call-1');
    return page !== null && !page.loading && !page.failed;
  },
};

function Probe({ read }: { read: () => boolean }): React.JSX.Element {
  return <p>{read() ? 'read' : 'missing'}</p>;
}

function open(children: React.ReactNode): {
  shown: () => string;
  comeBack: () => Promise<void>;
} {
  online = false;
  window.geniro = bridge as GeniroApi;
  const listeners = new Set<() => void>();
  const source: Pick<DaemonClient, 'onReconnect'> = {
    onReconnect: (listener) => {
      const heard = (): void => listener();
      listeners.add(heard);
      return () => listeners.delete(heard);
    },
  };
  const { root } = openRoot();
  act(() =>
    root.render(
      <ReconnectContext.Provider value={source}>
        <AgentsApiContext.Provider value={agents}>
          {children}
        </AgentsApiContext.Provider>
      </ReconnectContext.Provider>,
    ),
  );
  return {
    shown: () => document.body.textContent ?? '',
    comeBack: () =>
      act(async () => {
        online = true;
        listeners.forEach((listener) => listener());
      }),
  };
}

it.each(Object.entries(READS))(
  'a thread opened while the daemon was away reads %s once it is back',
  async (_what, read) => {
    const thread = open(<Probe read={read} />);
    await act(async () => undefined);
    expect(thread.shown()).toBe('missing');

    await thread.comeBack();
    await act(async () => undefined);

    expect(thread.shown()).toBe('read');
  },
);

it('a finished command opened while the daemon was away shows its output once it is back', async () => {
  const thread = open(
    <ShellOutputDialog
      shell={{
        id: 'call-1',
        command: 'pnpm build',
        description: null,
        background: false,
        handle: null,
        status: 'ended',
        exitCode: 0,
        startedAt: '2026-12-01T00:00:00Z',
        launchSeq: 1,
        trackedSeq: null,
        agentId: null,
        callId: null,
      }}
      onClose={() => undefined}
      load={shellOutput}
    />,
  );
  await act(async () => undefined);
  expect(thread.shown()).toContain('Failed to fetch');

  await thread.comeBack();

  expect(thread.shown()).toContain('built');
  expect(thread.shown()).not.toContain('Failed to fetch');
});
