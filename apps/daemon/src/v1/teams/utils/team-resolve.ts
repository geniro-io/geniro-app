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
  /** Ids an added agent is filed under here that the base has under another. */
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
  }
  return { members, uses, alias };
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

/**
 * The team a based team runs: the base's members less the ones it left out and
 * with its own added, then its differences over the base's, then the base's
 * blocks (its own version, or none) followed by its own.
 */
export function resolveBasedTeam(
  child: { slug: string; name: string; projectId: string | null },
  base: Omit<ResolvedTeam, 'under'>,
  changes: TeamChanges,
  agentOf: AgentReader,
): ResolvedTeam & { orphans: string[] } {
  const roster = rosterOf(base, changes, agentOf);
  const ids = new Set(roster.members.map((member) => member.id));
  const gone = new Set(changes.without ?? []);
  const here = (id: string): string => roster.alias.get(id) ?? id;
  const audienceHere = (
    audience: InstructionBlock['audience'],
    ofBase = false,
  ): InstructionBlock['audience'] =>
    audience === INSTRUCTION_BLOCK_EVERYONE ||
    (gone.size === 0 && (ofBase || roster.alias.size === 0))
      ? audience
      : [...new Set(ofBase ? audience : audience.map(here))].filter(
          (id) => !gone.has(id),
        );
  const lead = [
    changes.lead === undefined ? null : here(changes.lead),
    triggerMemberId(base.team),
  ].find((id) => id !== null && ids.has(id));
  if (lead === undefined || lead === null) {
    throw leadMissing(child.name);
  }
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
        audience: audienceHere(version.audience, own === undefined),
      };
    });
  const orphaned: InstructionBlock[] = Object.entries(changes.blockTexts ?? {})
    .filter(([id]) => !baseIds.has(id) && !off.has(id))
    .map(([id, own]) => ({ id, ...own }));
  const members = Object.fromEntries(
    Object.entries(changes.members ?? {})
      .sort(
        ([a], [b]) => Number(roster.alias.has(b)) - Number(roster.alias.has(a)),
      )
      .map(([id, change]) => [here(id), change]),
  );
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
      triggers: [{ kind: 'first-message', member: lead }],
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
      members,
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
    team: TeamSchema.parse({ ...team, name: child.name }),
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
