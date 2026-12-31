import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

import {
  isBasedAgent,
  type OwnAgentDefinition,
} from '../../agent-library/agent-library.types';
import {
  parseAgentYaml,
  serializeAgentYaml,
} from '../../agent-library/utils/saved-agent-yaml';
import type { BasedTeamDefinition, OwnTeamDefinition } from '../teams.types';
import {
  parseTeamDefinition,
  serializeBasedTeam,
  serializeOwnTeam,
} from './team-definition';

const AGENT = `# Ada, by hand
name: Ada
agent: claude
approval: auto
futureFeature:
  keep: true
mcpAllowed:
  - notes
pool:
  # the spare one
  - agent: claude
    configDir: /work
    approval: auto
    futureLimit: 3
    mcpAllowed: [gmail]
  - agent: codex
    approval: ask
    laterField: yes
`;

/** The agent as a window that turned its picked connections into switches saves it. */
function switched(source: string): string {
  const read = parseAgentYaml(source);
  if (isBasedAgent(read)) {
    throw new Error('an agent of its own');
  }
  const { mcpAllowed: _, pool, ...rest } = read;
  const [first, ...others] = pool!;
  const { mcpAllowed: _own, ...spare } = first!;
  const next: OwnAgentDefinition = {
    ...rest,
    mcpDisabled: ['linear'],
    pool: [{ ...spare, mcpDisabled: ['notes'] }, ...others],
  };
  return serializeAgentYaml(next, source);
}

describe('saving a file with fields this version does not know', () => {
  it('keeps them and the comments, in the agent and in each of its backups, and takes away only what went', () => {
    const out = switched(AGENT);
    expect(out).toContain('# Ada, by hand');
    expect(out).toContain('# the spare one');
    expect(parse(out)).toEqual({
      name: 'Ada',
      agent: 'claude',
      approval: 'auto',
      futureFeature: { keep: true },
      mcpDisabled: ['linear'],
      pool: [
        {
          agent: 'claude',
          configDir: '/work',
          approval: 'auto',
          futureLimit: 3,
          mcpDisabled: ['notes'],
        },
        { agent: 'codex', approval: 'ask', laterField: 'yes' },
      ],
    });
  });

  it('carries a backup’s own fields along when the backups are put in another order or one is removed', () => {
    const read = parseAgentYaml(AGENT) as OwnAgentDefinition;
    const [work, codex] = read.pool!;
    const poolOf = (pool: OwnAgentDefinition['pool']): unknown =>
      (
        parse(serializeAgentYaml({ ...read, pool }, AGENT)) as {
          pool: unknown[];
        }
      ).pool;
    expect(poolOf([codex!, work!])).toMatchObject([
      { agent: 'codex', laterField: 'yes' },
      { agent: 'claude', futureLimit: 3 },
    ]);
    expect(poolOf([codex!])).toEqual([
      { agent: 'codex', approval: 'ask', laterField: 'yes' },
    ]);
  });

  it('keeps them in a team and in what a team based on another changes', () => {
    const own = `name: Crew
futureRoot: 1
lead: ada
members:
  - id: ada
    uses: ada
    futureSeat: x
    changes:
      mcpAllowed: [notes]
      futureChange: y
`;
    const read = parseTeamDefinition(own);
    const definition = (read as { definition: OwnTeamDefinition }).definition;
    const next = serializeOwnTeam(
      {
        ...definition,
        members: definition.members.map(({ changes: _, ...ref }) => ({
          ...ref,
          changes: { mcpDisabled: ['figma'] },
        })),
      },
      own,
    );
    expect(parse(next)).toMatchObject({
      futureRoot: 1,
      members: [
        {
          id: 'ada',
          uses: 'ada',
          futureSeat: 'x',
          changes: { mcpDisabled: ['figma'], futureChange: 'y' },
        },
      ],
    });
    expect(next).not.toContain('mcpAllowed');

    const based = `name: Crew here
basedOn: crew
changes:
  futureChange: 1
  members:
    ada:
      mcpAllowed: [notes]
`;
    const basedOn = (
      parseTeamDefinition(based) as { definition: BasedTeamDefinition }
    ).definition;
    expect(
      parse(serializeBasedTeam({ ...basedOn, changes: {} }, based)),
    ).toEqual({
      name: 'Crew here',
      basedOn: 'crew',
      changes: { futureChange: 1 },
    });
  });
});
