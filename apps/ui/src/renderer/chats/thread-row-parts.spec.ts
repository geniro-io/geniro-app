import { describe, expect, it } from 'vitest';

import { PUBLISHED_IDENTITIES } from '../__fixtures__/agent-identities';
import { isTeamThread, runLabel } from './thread-row-parts';

const NO_TEAMS = new Map<string, string>();

describe('runLabel', () => {
  it('is the title when the thread has one', () => {
    expect(
      runLabel(
        {
          title: 'Fix the login loop',
          teamId: null,
          teamChild: null,
          teamOrigin: null,
          workerName: null,
          agentKind: 'claude',
        },
        NO_TEAMS,
        PUBLISHED_IDENTITIES,
      ),
    ).toBe('Fix the login loop');
  });

  it('names a thread with no title by its agent’s published short name, never its wire id', () => {
    expect(
      runLabel(
        {
          title: null,
          teamId: null,
          teamChild: null,
          teamOrigin: null,
          workerName: null,
          agentKind: 'cursor-agent',
        },
        NO_TEAMS,
        PUBLISHED_IDENTITIES,
      ),
    ).toBe('Cursor');
  });

  it('is the team’s name for a team run with no title, and chat when nothing names it', () => {
    expect(
      runLabel(
        {
          title: null,
          teamId: 'dev',
          teamChild: null,
          teamOrigin: null,
          workerName: null,
          agentKind: null,
        },
        new Map([['dev', 'Dev Team']]),
        PUBLISHED_IDENTITIES,
      ),
    ).toBe('Dev Team');
    expect(
      runLabel(
        {
          title: null,
          teamId: null,
          teamChild: null,
          teamOrigin: null,
          workerName: null,
          agentKind: null,
        },
        NO_TEAMS,
        PUBLISHED_IDENTITIES,
      ),
    ).toBe('chat');
  });
});

describe('a saved agent’s chat', () => {
  const run = {
    title: null,
    teamId: 'agent:grace',
    teamChild: null,
    teamOrigin: 'agent',
    workerName: 'Grace',
    agentKind: null,
  } as const;

  it('is named for the agent and reads as a chat, not a team', () => {
    expect(runLabel(run, NO_TEAMS, PUBLISHED_IDENTITIES)).toBe('Grace');
    expect(isTeamThread(run)).toBe(false);
    expect(
      runLabel({ ...run, workerName: null }, NO_TEAMS, PUBLISHED_IDENTITIES),
    ).toBe('chat');
  });

  it('names a project’s team as the library shows it, and by its name at the start once it is deleted', () => {
    const chat = {
      ...run,
      teamId: 'dev',
      teamChild: 'dev-acme-web',
      teamOrigin: null,
      workerName: 'Dev Team · acme-web',
    };
    expect(
      runLabel(
        chat,
        new Map([
          ['dev', 'Dev Team'],
          ['dev-acme-web', 'Dev Team for acme-web'],
        ]),
        PUBLISHED_IDENTITIES,
      ),
    ).toBe('Dev Team for acme-web');
    expect(runLabel(chat, new Map(), PUBLISHED_IDENTITIES)).toBe(
      'Dev Team · acme-web',
    );
  });
});
