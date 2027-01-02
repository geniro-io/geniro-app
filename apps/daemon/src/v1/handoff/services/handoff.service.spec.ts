import { describe, expect, it, vi } from 'vitest';

import type {
  AdapterConfig,
  HandoffResult,
} from '../../agents/adapters/adapter.types';
import type { AgentAdapter } from '../../agents/adapters/agent-adapter';
import { ClaudeAdapter } from '../../agents/adapters/claude/claude.adapter';
import type { CodeAccountService } from '../../agents/services/code-account.service';
import type { TurnFolderService } from '../../agents/services/turn-folder.service';
import {
  chosenAccount,
  unreadableAccount,
} from '../../code-accounts/__tests__/chosen-account';
import { AgentKind } from '../../runs/runs.types';
import { HandoffService } from './handoff.service';

/**
 * The service reaches four collaborators and its own job is small: pick the
 * agent, ask its adapter, and shape the answer. Doubles keep the test on that.
 */
function build(
  overrides: {
    run?: Record<string, unknown> | null;
    target?: HandoffResult;
    adapter?: AgentAdapter;
    handoffConfig?: AdapterConfig['handoff'];
    sessionId?: string | null;
    /** Registry keys holding a live process. */
    live?: string[];
    /** The key whose process is in a turn. */
    working?: string;
    /** The key whose process left a command running. */
    runsCommand?: string;
    /** The key whose process spoke outside a turn lately. */
    spokeLately?: string;
    /** The agent kind stamped on a team member's state row. */
    nodeAgentKind?: AgentKind;
    /** The run's `call_started` / `call_result` rows. */
    callRows?: { kind: string; payload: unknown }[];
    nodeRows?: { memberId: string; payload: string }[];
    turnFolders?: Pick<TurnFolderService, 'folderFor'>;
    codeAccounts?: CodeAccountService;
  } = {},
) {
  const live = new Set(overrides.live ?? []);
  const run = overrides.run === undefined ? CHAT_RUN : overrides.run;
  const handoffTarget = vi.fn(
    (): HandoffResult =>
      overrides.target ?? {
        ok: true,
        kind: 'command',
        command: 'claude',
        args: ['--resume', 'sess-1'],
        env: {},
      },
  );
  const handoffConfig: AdapterConfig['handoff'] = overrides.handoffConfig ?? {
    kind: 'resume-command' as const,
    resumeFlag: '--resume',
    heldFlag: null,
    modelFlag: '--model',
    sessionIdPattern: /^.+$/,
  };
  const adapter = {
    validateModel: (model: string | null | undefined) =>
      new ClaudeAdapter().validateModel(model),
    handoffTarget,
    getConfig: () => ({ handoff: handoffConfig }),
    // Derived from the SAME config, exactly as the base class derives it, so
    // this double cannot answer one thing through `getConfig` and another
    // through the method the service calls.
    handoffUnavailableReason: () =>
      handoffConfig.kind === 'unavailable' ? handoffConfig.reason : null,
    handsOverOnlyAtRest: () =>
      handoffConfig.kind === 'resume-command' &&
      handoffConfig.heldFlag === null,
  };
  const adapterFor = vi.fn(() => overrides.adapter ?? adapter);
  const service = new HandoffService(
    { fork: () => ({}) } as never,
    { getById: () => Promise.resolve(run) } as never,
    {
      rowsOfKinds: (_runId: string, kinds: readonly string[]) =>
        kinds.length === 1 && kinds[0] === 'system'
          ? Promise.reject(new Error('read every system row of the run'))
          : Promise.resolve(overrides.nodeRows ?? []),
      poolHandOffRows: () => Promise.resolve(overrides.nodeRows ?? []),
    } as never,
    {
      getByRunNode: () =>
        Promise.resolve(
          overrides.sessionId === null
            ? null
            : {
                agentSessionId: overrides.sessionId ?? 'sess-1',
                agentKind: overrides.nodeAgentKind ?? null,
                model: null,
              },
        ),
    } as never,
    {
      teamOf: () =>
        Promise.reject(new Error("the run's team must not be read")),
    } as never,
    { for: adapterFor } as never,
    {
      peek: (key: string) =>
        live.has(key) || key === overrides.working
          ? {
              idle: key !== overrides.working,
              parked: false,
              shellsRunning: key === overrides.runsCommand ? 1 : 0,
            }
          : null,
      holdsWorkFor: (key: string) => key === overrides.spokeLately,
      holdsAnyUnder: (prefix: string) =>
        [...live].some((key) => key.startsWith(prefix)),
    } as never,
    {
      rowsOfView: () => Promise.resolve(overrides.callRows ?? []),
    } as never,
    overrides.turnFolders as TurnFolderService | undefined,
    overrides.codeAccounts,
  );
  return { service, handoffTarget, adapterFor };
}

const CHAT_RUN = {
  id: 'run-1',
  teamId: null,
  agentKind: AgentKind.Claude,
  model: null,
  cwd: process.cwd(),
};

const TEAM_RUN = {
  id: 'run-1',
  teamId: 'dev-team',
  agentKind: null,
  model: null,
  cwd: process.cwd(),
};

describe('HandoffService — agent pool', () => {
  it.each([
    { sessionId: undefined, configDir: '/profiles/backup' },
    { sessionId: 'old-root', configDir: '/profiles/primary' },
    { sessionId: 'older-root', configDir: '/profiles/primary' },
  ])(
    'opens a root session $sessionId under its actual account',
    async ({ sessionId, configDir }) => {
      const { service, handoffTarget } = build({
        run: {
          ...TEAM_RUN,
          teamSnapshot: JSON.stringify({
            nodes: [
              {
                id: 'root',
                agent: 'claude',
                configDir: '/profiles/primary',
                pool: [{ agent: 'claude', configDir: '/profiles/backup' }],
              },
            ],
          }),
        },
        sessionId: 'current-root',
        nodeAgentKind: AgentKind.Claude,
        nodeRows: [
          {
            memberId: 'root',
            payload: '{"sessionId":"older-root","nodePoolMember":1}',
          },
          {
            memberId: 'root',
            payload: JSON.stringify({
              nodePoolHandOff: true,
              member: 2,
              fromMember: 1,
              previousSessionId: 'old-root',
            }),
          },
          { memberId: 'root', payload: 'null' },
          { memberId: 'root', payload: 'not-json' },
        ],
      });
      await service.resolve({ runId: 'run-1', memberId: 'root', sessionId });
      expect(handoffTarget).toHaveBeenCalledWith(
        expect.objectContaining({
          sessionId: sessionId ?? 'current-root',
          configDir,
        }),
      );
    },
  );

  it('refuses to hand a terminal session to an Ollama cloud model', async () => {
    const { service } = build({
      adapter: new ClaudeAdapter(),
      run: {
        id: 'run-1',
        teamId: null,
        agentKind: AgentKind.Claude,
        model: 'ollama/coder:cloud',
        cwd: process.cwd(),
      },
    });
    const fetcher = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          capabilities: ['completion', 'tools'],
          remote_host: 'https://ollama.com',
        }),
      ),
    );
    try {
      const target = await service.resolve({ runId: 'run-1' });
      expect(target).toEqual({
        kind: 'unavailable',
        command: null,
        args: [],
        cwd: null,
        env: {},
        display: null,
        unavailableReason:
          'Cannot use Ollama model coder:cloud: This Ollama model runs in the cloud, not offline.',
      });
    } finally {
      fetcher.mockRestore();
    }
  });

  it('reopens a pooled call thread under the pool member that ran it, not the member’s last stamp', async () => {
    const { service, handoffTarget, adapterFor } = build({
      run: {
        ...TEAM_RUN,
        teamSnapshot: JSON.stringify({
          nodes: [
            {
              id: 'eng',
              kind: 'agent',
              agent: 'claude',
              pool: [
                { agent: 'codex', configDir: '/profiles/b', model: 'gpt' },
              ],
            },
          ],
        }),
      },
      nodeAgentKind: AgentKind.Claude,
      callRows: [
        {
          kind: 'call_result',
          payload: {
            callId: 'call-1',
            callerNodeId: 'orch',
            calleeNodeId: 'eng',
            sessionId: 'thread-codex',
            member: 2,
          },
        },
      ],
    });

    await service.resolve({
      runId: 'run-1',
      memberId: 'eng',
      sessionId: 'thread-codex',
    });

    expect(adapterFor).toHaveBeenLastCalledWith(AgentKind.Codex);
    expect(handoffTarget).toHaveBeenCalledWith(
      expect.objectContaining({
        sessionId: 'thread-codex',
        configDir: '/profiles/b',
        model: 'gpt',
      }),
    );
  });
});

describe('HandoffService', () => {
  it('answers with the command that reopens THIS run’s own session', async () => {
    const { service, handoffTarget } = build();

    const target = await service.resolve({ runId: 'run-1' });

    // The stored session id is what makes it this conversation and not a fresh
    // one — the adapter must be asked with it, never with nothing.
    expect(handoffTarget).toHaveBeenCalledWith(
      expect.objectContaining({ sessionId: 'sess-1' }),
    );
    expect(target).toMatchObject({
      kind: 'command',
      command: 'claude',
      args: ['--resume', 'sess-1'],
      unavailableReason: null,
    });
  });

  it('opens the terminal in the folder the run moved to once its own was deleted', async () => {
    const asked: (string | null)[] = [];
    const { service } = build({
      run: {
        id: 'run-1',
        teamId: null,
        agentKind: AgentKind.Claude,
        model: null,
        cwd: '/deleted/worktree',
      },
      turnFolders: {
        folderFor: async (_runId, cwd) => {
          asked.push(cwd);
          return process.cwd();
        },
      },
    });

    const target = await service.resolve({ runId: 'run-1' });

    expect(asked).toEqual(['/deleted/worktree']);
    expect(target).toMatchObject({ kind: 'command', cwd: process.cwd() });
  });

  it('goes on in Terminal as the project’s GitHub account, or not at all when that cannot be told', async () => {
    const chosen = await build({
      codeAccounts: chosenAccount(),
    }).service.resolve({ runId: 'run-1' });
    expect(chosen).toMatchObject({
      env: { GH_CONFIG_DIR: '/data/work', GH_TOKEN: '' },
      display: expect.stringContaining('GH_CONFIG_DIR=/data/work'),
    });
    const unread = await build({
      codeAccounts: unreadableAccount(),
    }).service.resolve({ runId: 'run-1' });
    expect(unread).toMatchObject({
      kind: 'unavailable',
      unavailableReason: 'nothing was started',
    });
  });

  it('carries a pasteable line built from the same command it returns', async () => {
    // Two renderings of one invocation that could disagree is how a copied
    // command stops matching the button beside it.
    const { service } = build();

    const target = await service.resolve({ runId: 'run-1' });

    expect(target.display).toBe([target.command, ...target.args].join(' '));
  });

  it('reports the CLI’s OWN reason when it cannot reopen a conversation', async () => {
    // Probe-verified for cursor: `--resume` with an ACP session id silently
    // opens an EMPTY chat. A refusal that reached the user as a generic
    // "unsupported" would leave that indistinguishable from "not yet".
    const { service } = build({
      target: { ok: false, reason: 'unsupported' },
      handoffConfig: {
        kind: 'unavailable',
        reason: 'cursor-agent would open an empty chat',
      },
    });

    const target = await service.resolve({ runId: 'run-1' });

    expect(target.kind).toBe('unavailable');
    expect(target.unavailableReason).toBe(
      'cursor-agent would open an empty chat',
    );
    expect(target.command).toBeNull();
  });

  it('distinguishes "not yet" from "never"', async () => {
    // A chat whose first turn has not run has no session to open, and that is
    // a temporary state — saying the CLI cannot do it at all would be wrong.
    const { service } = build({ target: { ok: false, reason: 'no-session' } });

    const target = await service.resolve({ runId: 'run-1' });

    expect(target.unavailableReason).toMatch(/has not started a session yet/);
  });

  it('refuses rather than answers when the run does not exist', async () => {
    const { service } = build({ run: null });

    await expect(service.resolve({ runId: 'nope' })).rejects.toThrow(
      /RUN_NOT_FOUND|no run/,
    );
  });

  it('rejects a memberId on a chat run instead of quietly ignoring it', async () => {
    // A chat has one agent and no members; accepting a member id would answer for
    // a conversation the caller did not ask about.
    const { service } = build();

    await expect(
      service.resolve({ runId: 'run-1', memberId: 'worker' }),
    ).rejects.toThrow(/HANDOFF_NODE_UNEXPECTED|does not accept a memberId/);
  });

  it('hands a Claude conversation over only while its agent rests', async () => {
    const answerOf = async (
      overrides: Parameters<typeof build>[0],
      ask: { memberId?: string; sessionId?: string } = {},
    ) =>
      (await build(overrides).service.resolve({ runId: 'run-1', ...ask })).kind;

    expect(await answerOf({ live: ['run-1'] })).toBe('command');
    expect(await answerOf({ working: 'run-1' })).toBe('unavailable');
    expect(await answerOf({ live: ['run-1'], runsCommand: 'run-1' })).toBe(
      'unavailable',
    );
    const spoke = { live: ['run-1'], spokeLately: 'run-1' };
    expect(await answerOf(spoke)).toBe('command');
    expect(
      await answerOf({ ...spoke, run: { ...CHAT_RUN, status: 'running' } }),
    ).toBe('unavailable');

    const call = (callId: string, sessionId: string) => [
      {
        kind: 'call_result',
        payload: {
          callId,
          callerNodeId: 'lead',
          calleeNodeId: 'engineer',
          sessionId,
        },
      },
    ];
    const callRows = [...call('call-1', 'sess-1'), ...call('call-2', 'sess-2')];
    const team = {
      run: TEAM_RUN,
      nodeAgentKind: AgentKind.Claude,
      callRows,
      working: 'run-1::call:call-2',
    };
    const engineer = { memberId: 'engineer' };
    expect(await answerOf(team, { ...engineer, sessionId: 'sess-2' })).toBe(
      'unavailable',
    );
    expect(await answerOf(team, { ...engineer, sessionId: 'sess-1' })).toBe(
      'command',
    );
  });

  it('still hands a copy over while a CLI that gives one out works', async () => {
    const { service } = build({
      working: 'run-1',
      handoffConfig: {
        kind: 'resume-command',
        resumeFlag: 'resume',
        heldFlag: 'fork',
        modelFlag: '-m',
        sessionIdPattern: /^.+$/,
      },
    });
    expect((await service.resolve({ runId: 'run-1' })).kind).toBe('command');
  });

  it('tells the adapter the conversation is held while the chat keeps its process', async () => {
    // What a CLI allowing one process per conversation needs: codex refuses a
    // terminal's resume while geniro's kept process has the thread.
    const held = build({ live: ['run-1'] });
    await held.service.resolve({ runId: 'run-1' });
    expect(held.handoffTarget).toHaveBeenCalledWith(
      expect.objectContaining({ held: true }),
    );

    const released = build();
    await released.service.resolve({ runId: 'run-1' });
    expect(released.handoffTarget).toHaveBeenCalledWith(
      expect.objectContaining({ held: false }),
    );
  });

  it('reads a team member as held by its own process or any call process of the run', async () => {
    const ask = async (live: string[]): Promise<unknown> => {
      const { service, handoffTarget } = build({
        run: TEAM_RUN,
        nodeAgentKind: AgentKind.Codex,
        live,
      });
      await service.resolve({ runId: 'run-1', memberId: 'engineer' });
      return (handoffTarget.mock.calls[0] as unknown[])[0];
    };
    expect(await ask(['run-1::node:engineer'])).toMatchObject({ held: true });
    // A call's process is keyed by its conversation, which the request does
    // not name — any live one may hold the thread being handed over.
    expect(await ask(['run-1::call:call-3'])).toMatchObject({ held: true });
    expect(await ask(['run-2::call:call-3'])).toMatchObject({ held: false });
    expect(await ask([])).toMatchObject({ held: false });
  });

  it('prefers an explicitly requested thread over the member’s latest session', async () => {
    // One member can hold several threads (a call thread has its own
    // resume id); the caller naming one must not be overridden by the latest.
    const { service, handoffTarget } = build();

    await service.resolve({ runId: 'run-1', sessionId: 'thread-9' });

    expect(handoffTarget).toHaveBeenCalledWith(
      expect.objectContaining({ sessionId: 'thread-9' }),
    );
  });
});
