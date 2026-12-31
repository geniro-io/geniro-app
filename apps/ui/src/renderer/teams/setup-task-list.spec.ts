import { describe, expect, it, vi } from 'vitest';

import type { MemberProblem, MemberProblemKind } from './member-problems';
import { type SetupTaskFixes, setupTasksOf } from './setup-task-list';

const NAMES: Record<string, string> = {
  '': 'Default',
  '/work': 'Work',
  '/home': 'Home',
};

function finding(
  kind: MemberProblemKind,
  configDir: string | null,
  servers: string[] = [],
  more: Partial<MemberProblem> = {},
): MemberProblem {
  return {
    key: `${kind}:${configDir}:${servers.join()}`,
    memberId: 'nick',
    kind,
    level: 'warning',
    message: '',
    agent: 'claude',
    configDir,
    server: servers.length === 1 ? servers[0]! : null,
    servers,
    poolMember: configDir === null ? null : configDir === '/work' ? 2 : 3,
    ...more,
  };
}

function tasks(problems: MemberProblem[], backups = 2) {
  const fixes = {
    openConnections: vi.fn<SetupTaskFixes['openConnections']>(),
    signIn: vi.fn<SetupTaskFixes['signIn']>(),
    openAgentSettings: vi.fn<SetupTaskFixes['openAgentSettings']>(),
    openPlace: vi.fn<SetupTaskFixes['openPlace']>(),
  };
  const list = setupTasksOf(problems, {
    backups,
    agentLabelOf: () => 'Claude',
    accountOf: ({ configDir }) => ({ name: NAMES[configDir ?? '']! }),
    fixes,
  });
  return { list, fixes };
}

describe('setupTasksOf', () => {
  it('names the account and the connection a backup waits for, says the agent works, and signs in to that one', () => {
    const problem = finding('mcp_needs_auth', '/work', ['sentry']);
    const { list, fixes } = tasks([problem]);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({
      title: 'Backup needs sign-in',
      lines: [{ name: 'Work', detail: 'sentry' }],
      note: 'Works now. Needed only when a limit is hit.',
      fix: { label: 'Sign in' },
      backupOnly: true,
    });
    list[0]!.fix!.run();
    expect(fixes.openConnections).toHaveBeenCalledWith(
      { server: 'sentry', problem },
      true,
    );
  });

  it('makes one task of several accounts, whose press shows them and signs in to none', () => {
    const { list, fixes } = tasks([
      finding('mcp_needs_auth', '/work', ['sentry']),
      finding('mcp_needs_auth', '/home', ['linear', 'notion', 'figma']),
    ]);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({
      title: 'Backups need sign-in',
      lines: [
        { name: 'Work', detail: 'sentry' },
        { name: 'Home', detail: '3 MCP servers', counted: true },
      ],
      fix: { label: 'Show' },
    });
    list[0]!.fix!.run();
    expect(fixes.openConnections).toHaveBeenCalledWith(null, false);
  });

  it('names no account for an agent without backups', () => {
    expect(
      tasks([finding('mcp_needs_auth', null, ['sentry'])], 0).list[0],
    ).toMatchObject({
      title: 'sentry needs sign-in',
      lines: [],
      note: 'It works without it until you sign in.',
    });
  });

  it('is no quiet matter of a backup once the agent’s own account waits too', () => {
    const [task] = tasks([
      finding('mcp_needs_auth', null, ['sentry']),
      finding('mcp_needs_auth', '/work', ['sentry']),
    ]).list;
    expect(task).toMatchObject({
      title: 'Sign-in needed',
      fix: { label: 'Show' },
    });
    expect(task!.backupOnly).toBeUndefined();
  });

  it('puts what stops the agent first, and says so', () => {
    const { list, fixes } = tasks([
      finding('mcp_needs_auth', '/work', ['sentry']),
      finding('profile_missing', '/home', [], { level: 'error' }),
    ]);
    expect(list.map(({ level }) => level)).toEqual(['error', 'warning']);
    expect(list[0]).toMatchObject({
      title: 'Its account folder is gone',
      lines: [{ name: 'Home' }],
      note: 'It can’t run until this is fixed.',
    });
    list[0]!.fix!.run();
    expect(fixes.openPlace).toHaveBeenCalledWith(3);
  });

  it('tells two signed-out accounts of one app apart, each with its own sign-in', () => {
    const { list, fixes } = tasks([
      finding('signed_out', '/work'),
      finding('signed_out', '/home'),
    ]);
    expect(list.map(({ lines }) => lines[0]!.name)).toEqual(['Work', 'Home']);
    list[1]!.fix!.run();
    expect(fixes.signIn).toHaveBeenCalledWith('claude', '/home');
  });

  it('says an app that is missing stops the agent only when no other account can take over', () => {
    const missing = finding('cli_missing', '/work');
    expect(tasks([missing]).list[0]!.note).toBe('Its other accounts are used.');
    expect(
      tasks([finding('cli_missing', null), missing], 1).list[0]!.note,
    ).toBe('It can’t run until this is fixed.');
  });
});
