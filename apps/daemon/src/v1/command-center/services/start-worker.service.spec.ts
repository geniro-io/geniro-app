import { BadRequestException } from '@packages/common';
import { describe, expect, it, vi } from 'vitest';

import type { AgentLibraryStore } from '../../agent-library/services/agent-library-store.service';
import type { LibraryEntry } from '../../agent-library/utils/library-scope';
import type { StartThreadInput } from '../../agents/chat.types';
import type { AgentAdapterRegistry } from '../../agents/services/agent-adapter.registry';
import { Project } from '../../projects/entity/project.entity';
import type { TeamOverlayService } from '../../teams/services/team-overlay.service';
import { StartWorkerService } from './start-worker.service';

function entry(
  id: string,
  name: string,
  projectId: string | null = null,
): LibraryEntry {
  return { id, name, projectId, basedOn: null, insteadOf: null };
}

const ENTRIES = [
  entry('grace', 'Grace · Reviewer'),
  entry('ada-1', 'Ada'),
  entry('ada-2', 'ada'),
  entry('linus', 'Linus', 'project-2'),
  entry('torn', 'Torn'),
];

const agentAlone = vi.fn((id: string) =>
  id === 'torn'
    ? Promise.reject(
        new BadRequestException(
          'AGENT_YAML_INVALID',
          'The file of agent torn cannot be read',
        ),
      )
    : Promise.resolve({
        agentId: id,
        team: {
          members: [{ name: `Agent ${id}`, model: 'opus', approval: 'ask' }],
        },
      }),
);

const service = new StartWorkerService(
  {
    files: () => Promise.resolve({}),
    entriesOf: () => ENTRIES,
  } as unknown as AgentLibraryStore,
  {
    agentAlone,
    list: () => Promise.resolve([{ slug: 'dev-team', name: 'Dev Team' }]),
    effectiveBySlug: (slug: string) =>
      slug === 'dev-team'
        ? Promise.resolve({
            team: {
              name: 'Dev Team',
              members: [{ approval: 'ask' }, { approval: 'auto' }],
            },
            overlay: null,
          })
        : Promise.reject(
            new BadRequestException('TEAM_NOT_FOUND', `no team ${slug}`),
          ),
  } as unknown as TeamOverlayService,
  {
    all: () =>
      new Map([
        ['codex', { getConfig: () => ({ identity: { shortName: 'Codex' } }) }],
        [
          'cursor-agent',
          { getConfig: () => ({ identity: { shortName: 'Cursor' } }) },
        ],
      ]),
  } as unknown as AgentAdapterRegistry,
);

function projectOf(id: string, over: Partial<Project> = {}): Project {
  return Object.assign(new Project(), {
    id,
    name: 'Web',
    agentId: null,
    teamSlug: null,
    ...over,
  });
}

function asked(over: Partial<StartThreadInput>): StartThreadInput {
  return {
    project: 'web',
    title: 'T',
    brief: 'B',
    watch: false,
    card: false,
    ...over,
  };
}

const find = (
  over: Partial<StartThreadInput>,
  project = projectOf('project-1'),
) => service.find(project, asked(over));

describe('StartWorkerService', () => {
  it.each<[string, Partial<StartThreadInput>]>([
    ['UNKNOWN_AGENT', { saved_agent: 'Nobody' }],
    ['AMBIGUOUS_AGENT', { saved_agent: 'ada' }],
    ['AGENT_ELSEWHERE', { saved_agent: 'linus' }],
    ['AGENT_CANNOT_RUN', { saved_agent: 'torn' }],
    ['UNKNOWN_TEAM', { team: 'ops' }],
    ['UNKNOWN_CLI', { agent: 'gemini' }],
    ['ONE_WORKER', { agent: 'codex', saved_agent: 'grace' }],
    ['NO_WORKER', {}],
  ])('refuses %s before anything is asked of the user', async (code, over) => {
    expect(await find(over)).toMatchObject({ status: 'refused', code });
  });

  it('names what comes close to a name nothing answers to', async () => {
    expect(await find({ saved_agent: 'Grace the reviewer' })).toMatchObject({
      reason: expect.stringContaining('Grace · Reviewer (grace)'),
    });
  });

  it('finds an agent by its exact name, and one of a project in that project', async () => {
    expect(await find({ saved_agent: 'grace · reviewer' })).toMatchObject({
      target: { agentId: 'grace' },
      runsAs: { kind: 'agent', byDefault: false, approval: 'ask' },
    });
    expect(
      await find({ saved_agent: 'Linus' }, projectOf('project-2')),
    ).toMatchObject({ target: { agentId: 'linus' } });
  });

  it('says the project chose the worker when the call named none', async () => {
    expect(
      await find({}, projectOf('project-1', { agentId: 'grace' })),
    ).toMatchObject({
      target: { agentId: 'grace' },
      runsAs: { byDefault: true },
    });
  });

  it('knows a team’s approvals only when its members share one, and that a board card runs it in auto', async () => {
    expect(await find({ team: 'Dev Team' })).toMatchObject({
      target: { teamSlug: 'dev-team' },
      runsAs: { members: 2, approval: null },
    });
    expect(await find({ team: 'dev-team', card: true })).toMatchObject({
      runsAs: { approval: 'auto' },
    });
  });

  it('says a saved agent on a board card runs in auto, named by the call or by the project', async () => {
    expect(await find({ saved_agent: 'Grace', card: true })).toMatchObject({
      runsAs: { kind: 'agent', approval: 'auto' },
    });
    expect(
      await find({ card: true }, projectOf('project-1', { agentId: 'grace' })),
    ).toMatchObject({ runsAs: { byDefault: true, approval: 'auto' } });
  });

  it('takes a CLI by the name people call it', async () => {
    expect(await find({ agent: 'Cursor' })).toMatchObject({
      target: { agentKind: 'cursor-agent' },
      runsAs: { kind: 'cli', name: 'Cursor' },
    });
  });
});
