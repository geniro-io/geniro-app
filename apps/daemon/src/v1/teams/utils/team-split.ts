import { BadRequestException } from '@packages/common';

import type { SavedAgent } from '../../agent-library/agent-library.types';
import {
  type OwnTeamDefinition,
  type Team,
  type TeamChanges,
  type TeamMember,
  type TeamMemberRef,
  type TeamOverlayMember,
  type TeamOverlayMemberSettings,
} from '../teams.types';
import { changedMember, OVERLAY_MODEL_FIELDS } from './team-overlay';
import { triggerMemberId } from './team-roster';

const IDENTITY_FIELDS = [
  'name',
  'role',
  'character',
  'avatar',
  'commitEmail',
] as const satisfies readonly (keyof SavedAgent)[];

const SETTING_FIELDS = [
  'agent',
  ...OVERLAY_MODEL_FIELDS,
] as const satisfies readonly (keyof TeamOverlayMemberSettings)[];

const LIST_FIELDS = [
  'pool',
  'mcpDisabled',
  'mcpAllowed',
  'mcpRegistryDisabled',
  'mcpByAccount',
] as const satisfies readonly (keyof SavedAgent & keyof TeamOverlayMember)[];

export function sameJson(a: unknown, b: unknown): boolean {
  return stable(a) === stable(b);
}

function stable(value: unknown): string {
  return JSON.stringify(value ?? null, (_key, inner: unknown) =>
    inner !== null && typeof inner === 'object' && !Array.isArray(inner)
      ? Object.fromEntries(
          Object.entries(inner as Record<string, unknown>)
            .filter(([, entry]) => entry !== undefined)
            .sort(([a], [b]) => a.localeCompare(b)),
        )
      : inner,
  );
}

function put<T extends object>(target: T, key: keyof T, value: unknown): void {
  if (value === undefined) {
    delete target[key];
  } else {
    (target as Record<keyof T, unknown>)[key] = value;
  }
}

function notSplit(name: string, what: string): never {
  throw new BadRequestException(
    'TEAM_NOT_SPLIT',
    `${name}: ${what}. Change it on the agent's own page or on this team's.`,
  );
}

/** An agent's instructions once the text this team adds after them is taken off the end. */
function ownInstructions(
  name: string,
  text: string | undefined,
  extra: string | undefined,
): string | undefined {
  const tail = extra?.trim();
  if (!tail || text === undefined) {
    return text;
  }
  if (text === tail) {
    return undefined;
  }
  const ending = `\n\n${tail}`;
  return text.endsWith(ending)
    ? text.slice(0, -ending.length)
    : notSplit(
        name,
        'the new instructions no longer end with the text this team adds to them',
      );
}

function agentOf(member: TeamMember): SavedAgent {
  const { id: _id, ...agent } = member;
  return agent;
}

/**
 * One member's new form, taken apart: who it is goes to its agent; each
 * setting goes back where its value came from, this team's differences or the
 * agent.
 */
export function splitMember(
  agent: SavedAgent,
  change: TeamOverlayMember | undefined,
  next: TeamMember,
): { agent: SavedAgent; change: TeamOverlayMember } {
  const nextAgent: SavedAgent = { ...agent };
  const nextChange: TeamOverlayMember = {
    ...change,
    ...(change?.settings === undefined
      ? {}
      : { settings: { ...change.settings } }),
  };
  const before = changedMember({ id: next.id, ...agent }, change ?? {});
  for (const field of IDENTITY_FIELDS) {
    if (!sameJson(before[field], next[field])) {
      put(nextAgent, field, next[field]);
    }
  }
  if (before.instructions !== next.instructions) {
    put(
      nextAgent,
      'instructions',
      ownInstructions(next.name, next.instructions, change?.extraInstructions),
    );
  }
  const settings = nextChange.settings;
  const cliMoved = before.agent !== next.agent;
  const own = (field: (typeof SETTING_FIELDS)[number]): boolean =>
    settings !== undefined &&
    (settings[field] !== undefined || settings.agent !== undefined);
  if (cliMoved && settings !== undefined && !own('agent')) {
    // The team's own model was written for the CLI the member leaves.
    nextChange.settings = settingsOver(nextAgent, next);
  } else {
    for (const field of SETTING_FIELDS) {
      if (sameJson(before[field], next[field])) {
        continue;
      }
      if (own(field)) {
        put(settings!, field, next[field] ?? null);
      } else {
        put(nextAgent, field, next[field]);
      }
    }
  }
  for (const field of LIST_FIELDS) {
    if (sameJson(before[field], next[field])) {
      continue;
    }
    if (change?.[field] === undefined) {
      put(nextAgent, field, next[field]);
    } else {
      put(
        nextChange,
        field,
        next[field] ?? (field === 'mcpAllowed' ? null : []),
      );
    }
  }
  const { forAgent: _, ...rest } = nextChange;
  const landed: TeamOverlayMember =
    rest.settings === undefined || rest.settings.agent !== undefined
      ? rest
      : { ...rest, forAgent: change?.forAgent ?? nextAgent.agent };
  const back = changedMember({ id: next.id, ...nextAgent }, landed);
  if (!sameJson(back, next)) {
    const field = Object.keys({ ...back, ...next }).find(
      (key) =>
        !sameJson(back[key as keyof TeamMember], next[key as keyof TeamMember]),
    );
    return notSplit(
      next.name,
      `its ${field ?? 'settings'} cannot be set back to nothing while its agent has a value`,
    );
  }
  return { agent: nextAgent, change: landed };
}

/** Every setting of `member`, as differences over `below`. */
export function settingsOver(
  below: Pick<TeamMember, 'agent' | (typeof OVERLAY_MODEL_FIELDS)[number]>,
  member: TeamMember,
): TeamOverlayMemberSettings {
  const out: TeamOverlayMemberSettings = {};
  for (const field of SETTING_FIELDS) {
    if (member[field] !== undefined) {
      put(out, field, member[field]);
    } else if (below.agent === member.agent && below[field] !== undefined) {
      put(out, field, null);
    }
  }
  return out;
}

export interface SplitAgent {
  /** The saved agent the member is; null for one the library does not hold yet. */
  id: string | null;
  memberId: string;
  agent: SavedAgent;
}

export interface SplitTeam {
  /** Every setting of the file but its members. */
  shell: Omit<OwnTeamDefinition, 'members'>;
  members: { id: string; uses: string | null; changes: TeamOverlayMember }[];
  /** The agents the change wrote, new ones included. */
  agents: SplitAgent[];
}

/** A whole team as sent, taken apart into the team's file and the agents it changes. */
export function splitTeam(
  before: OwnTeamDefinition | null,
  readAgent: (id: string) => SavedAgent,
  next: Team,
): SplitTeam {
  const refs = new Map((before?.members ?? []).map((ref) => [ref.id, ref]));
  const agents: SplitAgent[] = [];
  const { members, triggers: _triggers, ...rest } = next;
  const placed = members.map((member) => {
    const ref = refs.get(member.id);
    if (ref === undefined) {
      agents.push({ id: null, memberId: member.id, agent: agentOf(member) });
      return { id: member.id, uses: null, changes: {} };
    }
    const held = readAgent(ref.uses);
    const { agent, change } = splitMember(held, ref.changes, member);
    if (!sameJson(held, agent)) {
      agents.push({ id: ref.uses, memberId: member.id, agent });
    }
    return { id: member.id, uses: ref.uses, changes: change };
  });
  return {
    shell: {
      ...rest,
      ...(before?.project === undefined ? {} : { project: before.project }),
      ...(before?.insteadOf === undefined
        ? {}
        : { insteadOf: before.insteadOf }),
      lead: triggerMemberId(next) ?? next.members[0]?.id ?? '',
    },
    members: placed,
    agents,
  };
}

/**
 * The same change of a base team's whole form, kept by one team based on it
 * instead; null when it moves something only the base or an agent holds.
 */
export function asOwnChanges(
  before: Team,
  next: Team,
  changes: TeamChanges,
): TeamChanges | null {
  const { members: _m, triggers: _t, instructionBlocks: _b, ...was } = before;
  const { members: _n, triggers: _u, instructionBlocks: _c, ...now } = next;
  if (!sameJson(was, now)) {
    return null;
  }
  const out: TeamChanges = {
    ...changes,
    members: { ...changes.members },
    blockTexts: { ...changes.blockTexts },
  };
  const lead = triggerMemberId(next);
  if (lead !== null && lead !== triggerMemberId(before)) {
    out.lead = lead;
  }
  const kept = new Set(next.members.map((member) => member.id));
  const known = new Map(before.members.map((member) => [member.id, member]));
  out.without = [
    ...new Set([
      ...(changes.without ?? []),
      ...before.members
        .map((member) => member.id)
        .filter((id) => !kept.has(id)),
    ]),
  ];
  for (const member of next.members) {
    const base = known.get(member.id);
    if (base === undefined) {
      return null;
    }
    if (sameJson(base, member)) {
      continue;
    }
    const change = differenceOf(base, member);
    if (change === null) {
      return null;
    }
    out.members![member.id] = joined(out.members?.[member.id], change);
  }
  const blocks = new Map(
    before.instructionBlocks.map((block) => [block.id, block]),
  );
  for (const block of next.instructionBlocks) {
    const base = blocks.get(block.id);
    const { id, ...text } = block;
    if (base === undefined) {
      out.instructionBlocks = [...(out.instructionBlocks ?? []), block];
    } else if (!sameJson(base, block)) {
      out.blockTexts![id] = text;
    }
    blocks.delete(id);
  }
  if (blocks.size > 0) {
    out.blocksOff = [...new Set([...(out.blocksOff ?? []), ...blocks.keys()])];
  }
  return out;
}

/** What laid over `base` gives `next`, or null when no set of differences does. */
export function differenceOf(
  base: TeamMember,
  next: TeamMember,
): TeamOverlayMember | null {
  const out: TeamOverlayMember = {};
  if (base.instructions !== next.instructions) {
    const start = base.instructions?.trimEnd() ?? '';
    out.extraInstructions = (next.instructions ?? '')
      .slice(start.length)
      .trim();
  }
  if (base.agent !== next.agent) {
    out.settings = settingsOver(base, next);
  } else {
    const settings: TeamOverlayMemberSettings = {};
    for (const field of OVERLAY_MODEL_FIELDS) {
      if (!sameJson(base[field], next[field])) {
        put(settings, field, next[field] ?? null);
      }
    }
    if (Object.keys(settings).length > 0) {
      out.forAgent = base.agent;
      out.settings = settings;
    }
  }
  for (const field of LIST_FIELDS) {
    if (!sameJson(base[field], next[field])) {
      put(out, field, next[field] ?? (field === 'mcpAllowed' ? null : []));
    }
  }
  return sameJson(changedMember(base, out), next) ? out : null;
}

function joined(
  held: TeamOverlayMember | undefined,
  added: TeamOverlayMember,
): TeamOverlayMember {
  const extraInstructions = [held?.extraInstructions, added.extraInstructions]
    .map((text) => text?.trim())
    .filter(Boolean)
    .join('\n\n');
  const settings =
    added.settings?.agent !== undefined
      ? added.settings
      : { ...held?.settings, ...added.settings };
  return {
    ...held,
    ...added,
    ...(Object.keys(settings).length === 0 ? {} : { settings }),
    ...(extraInstructions === '' ? {} : { extraInstructions }),
  };
}

export function refOf(
  id: string,
  uses: string,
  changes: TeamOverlayMember,
): TeamMemberRef {
  return Object.keys(changes).length === 0
    ? { id, uses }
    : { id, uses, changes };
}
