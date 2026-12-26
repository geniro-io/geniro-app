import { BadRequestException } from '@packages/common';

import type { SavedAgent } from '../../agent-library/agent-library.types';
import {
  INSTRUCTION_BLOCK_EVERYONE,
  type InstructionBlock,
  type OwnTeamDefinition,
  type Team,
  type TeamChanges,
  type TeamMember,
  TeamSchema,
} from '../teams.types';
import { applyTeamOverlay, changedMember } from './team-overlay';
import { triggerMemberId } from './team-roster';

/** The saved agent under an id, or a refusal thrown by the library. */
export type AgentReader = (id: string) => SavedAgent;

export interface ResolvedTeam {
  team: Team;
  /** Saved agent behind each member, by member id. */
  uses: Record<string, string>;
  /** Each member without what this team changes about it. */
  under: TeamMember[];
}

export function resolveOwnTeam(
  definition: OwnTeamDefinition,
  agentOf: AgentReader,
): ResolvedTeam {
  const {
    project: _project,
    insteadOf: _insteadOf,
    lead,
    members,
    ...rest
  } = definition;
  const under = members.map((ref): TeamMember => ({
    id: ref.id,
    ...agentOf(ref.uses),
  }));
  return {
    under,
    team: {
      ...rest,
      members: members.map(({ changes }, index) =>
        changes === undefined
          ? under[index]!
          : changedMember(under[index]!, changes),
      ),
      triggers: [{ kind: 'first-message', member: lead }],
    },
    uses: Object.fromEntries(members.map((ref) => [ref.id, ref.uses])),
  };
}

/** Where a based team's own blocks are filed in a run: by its project, or by itself when it is shared. */
export function blockScopeOf(slug: string, projectId: string | null): string {
  return projectId === null ? `team:${slug}` : `project:${projectId}`;
}

interface Roster {
  members: TeamMember[];
  uses: Record<string, string>;
  /** The added agents the base does not have itself, under the ids they run by. */
  add: NonNullable<TeamChanges['add']>;
  /** Ids an added agent is filed under here that it runs by another. */
  alias: Map<string, string>;
}

function rosterOf(
  base: Omit<ResolvedTeam, 'under'>,
  changes: TeamChanges,
  agentOf: AgentReader,
): Roster {
  const without = new Set(changes.without ?? []);
  const members = base.team.members.filter((member) => !without.has(member.id));
  const uses = Object.fromEntries(
    members.map((member) => [member.id, base.uses[member.id] ?? member.id]),
  );
  const alias = new Map<string, string>();
  const add: Roster['add'] = [];
  for (const added of changes.add ?? []) {
    const same = members.find((member) => uses[member.id] === added.uses);
    if (same !== undefined) {
      if (same.id !== added.id) {
        alias.set(added.id, same.id);
      }
      continue;
    }
    let id = added.id;
    for (let at = 2; members.some((member) => member.id === id); at += 1) {
      id = `${added.id}-${at}`;
    }
    if (id !== added.id) {
      alias.set(added.id, id);
    }
    members.push({ id, ...agentOf(added.uses) });
    uses[id] = added.uses;
    add.push({ id, uses: added.uses });
  }
  return { members, uses, add, alias };
}

/**
 * What a based team changes, by the ids its members run under: once its base
 * has an agent it had added itself, what it set on that agent is the base
 * member's, and the agent is there once.
 */
function byRunIds(changes: TeamChanges, { add, alias }: Roster): TeamChanges {
  if (alias.size === 0) {
    return changes;
  }
  const here = (id: string): string => alias.get(id) ?? id;
  const audienceHere = <T extends Pick<InstructionBlock, 'audience'>>(
    block: T,
  ): T =>
    block.audience === INSTRUCTION_BLOCK_EVERYONE
      ? block
      : { ...block, audience: [...new Set(block.audience.map(here))] };
  return {
    ...changes,
    add,
    ...(changes.lead === undefined ? {} : { lead: here(changes.lead) }),
    ...(changes.members === undefined
      ? {}
      : {
          // What is already filed under the base's own id wins.
          members: Object.fromEntries(
            Object.entries(changes.members)
              .sort(([a], [b]) => Number(alias.has(b)) - Number(alias.has(a)))
              .map(([id, change]) => [here(id), change]),
          ),
        }),
    ...(changes.blockTexts === undefined
      ? {}
      : {
          blockTexts: Object.fromEntries(
            Object.entries(changes.blockTexts).map(([id, block]) => [
              id,
              audienceHere(block),
            ]),
          ),
        }),
    ...(changes.instructionBlocks === undefined
      ? {}
      : { instructionBlocks: changes.instructionBlocks.map(audienceHere) }),
  };
}

function without<T>(record: T, keys: readonly (keyof T)[]): T {
  const out = { ...record };
  for (const key of keys) {
    delete out[key];
  }
  return out;
}

/** Why a based team cannot say who takes the first message. */
export function leadMissing(name: string): BadRequestException {
  return new BadRequestException(
    'TEAM_LEAD_MISSING',
    `${name} has nobody to take the first message: the lead is not in it. Pick a lead on its page.`,
  );
}

/** `team`, refused while nobody in it takes the first message. */
export function ledTeam(team: Team): Team {
  if (triggerMemberId(team) === null) {
    throw leadMissing(team.name);
  }
  return team;
}

/**
 * The team a based team runs: the base's members less the ones it left out and
 * with its own added, then its differences over the base's, then the base's
 * blocks (its own version, or none) followed by its own. One whose lead is
 * gone comes back without a trigger: its page picks one, a run is refused
 * ({@link leadMissing}).
 */
export function resolveBasedTeam(
  child: { slug: string; name: string; projectId: string | null },
  base: Omit<ResolvedTeam, 'under'>,
  written: TeamChanges,
  agentOf: AgentReader,
): ResolvedTeam & { orphans: string[]; changes: TeamChanges } {
  const roster = rosterOf(base, written, agentOf);
  const changes = byRunIds(written, roster);
  const ids = new Set(roster.members.map((member) => member.id));
  const gone = new Set(changes.without ?? []);
  const audienceHere = (
    audience: InstructionBlock['audience'],
  ): InstructionBlock['audience'] =>
    audience === INSTRUCTION_BLOCK_EVERYONE || gone.size === 0
      ? audience
      : audience.filter((id) => !gone.has(id));
  const lead = [changes.lead, triggerMemberId(base.team)].find(
    (id) => id !== undefined && id !== null && ids.has(id),
  );
  const scope = blockScopeOf(child.slug, child.projectId);
  const off = new Set(changes.blocksOff ?? []);
  const baseIds = new Set(base.team.instructionBlocks.map((block) => block.id));
  const blocks: InstructionBlock[] = base.team.instructionBlocks
    .filter((block) => !off.has(block.id))
    .map((block) => {
      const own = changes.blockTexts?.[block.id];
      const version = own === undefined ? block : { id: block.id, ...own };
      return {
        ...version,
        audience: audienceHere(version.audience),
      };
    });
  const orphaned: InstructionBlock[] = Object.entries(changes.blockTexts ?? {})
    .filter(([id]) => !baseIds.has(id) && !off.has(id))
    .map(([id, own]) => ({ id, ...own }));
  const stages = base.team.stages?.map((stage) =>
    stage.responsible === undefined || gone.size === 0
      ? stage
      : {
          ...stage,
          responsible: stage.responsible.filter((id) => !gone.has(id)),
        },
  );
  const { team, orphans } = applyTeamOverlay(
    {
      ...base.team,
      members: roster.members,
      triggers: [
        { kind: 'first-message', member: lead ?? roster.members[0]?.id ?? '' },
      ],
      instructionBlocks: blocks,
      ...(stages === undefined ? {} : { stages }),
    },
    {
      ...without(changes as TeamChanges, [
        'lead',
        'without',
        'add',
        'blockTexts',
        'blocksOff',
      ]),
      instructionBlocks: [
        ...orphaned,
        ...(changes.instructionBlocks ?? []).map((block) => ({
          ...block,
          audience: audienceHere(block.audience),
        })),
      ],
    },
    scope,
  );
  return {
    changes,
    team: TeamSchema.parse({
      ...team,
      name: child.name,
      ...(lead == null ? { triggers: [] } : {}),
    }),
    uses: roster.uses,
    under: [
      ...base.team.members,
      ...roster.members.filter(
        (member) => !base.team.members.some((entry) => entry.id === member.id),
      ),
    ],
    orphans,
  };
}
