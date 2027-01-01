import { z } from 'zod';

import type { Run } from '../../runs/entity/run.entity';
import { triggerMemberId } from '../../teams/utils/team-roster';
import { AgentStartHoldSchema, SINGLE_AGENT_NODE } from '../chat.types';
import { isChatTeamRun } from './run-kind';

/** One member removed from a run's team while it ran (`Run.teamDeparted`). */
export const RunTeamDepartureSchema = z.object({
  memberId: z.string(),
  leftAt: z.string(),
});
export type RunTeamDeparture = z.infer<typeof RunTeamDepartureSchema>;

/** `Run.teamDeparted` as it stands; an unreadable column reads as none. */
export function readTeamDepartures(column: string | null): RunTeamDeparture[] {
  if (column === null) {
    return [];
  }
  try {
    const parsed = z
      .array(RunTeamDepartureSchema)
      .safeParse(JSON.parse(column));
    return parsed.success ? parsed.data : [];
  } catch {
    return [];
  }
}

/** One agent that joined a run while it ran (`Run.teamJoined`). */
export const RunJoinedAgentSchema = z.object({
  memberId: z.string(),
  /** Null for an agent described in the chat, which no library holds. */
  agentId: z.string().nullable(),
  /** Whether an agent that was itself called may call it. */
  callable: z.boolean(),
  joinedAt: z.string(),
  by: z.enum(['agent', 'user']),
});
export type RunJoinedAgent = z.infer<typeof RunJoinedAgentSchema>;

/** `Run.teamJoined` as it stands; an unreadable column reads as none. */
export function readJoinedAgents(column: string | null): RunJoinedAgent[] {
  if (column === null) {
    return [];
  }
  try {
    const parsed = z.array(RunJoinedAgentSchema).safeParse(JSON.parse(column));
    return parsed.success ? parsed.data : [];
  } catch {
    return [];
  }
}

/** A call geniro accepted for a chat that has not begun (`Run.pendingAgentCalls`). */
export const PendingAgentCallSchema = z.object({
  callId: z.string(),
  /** Names this one start for good, on its `call_started` row too: `callId` is given again once nothing waits. */
  launchId: z.string().optional(),
  /** The saved agent called; null when `described` says who it is. */
  agentId: z.string().nullable(),
  /** An agent described in the chat: its whole team member, whose schema `v1/teams` owns. */
  described: z.record(z.string(), z.unknown()).optional(),
  name: z.string(),
  title: z.string(),
  message: z.string(),
  mode: z.enum(['sync', 'async', 'fire_and_forget']),
  folder: z.string().optional(),
  member: z.number().int().optional(),
  /** What the last end of a turn found in the way, as the chat was told. */
  waitsFor: z.string().optional(),
  hold: AgentStartHoldSchema.optional(),
  /** What the lead is told once this call begins: the user's note on Start, or what became of a call before it. */
  leadNote: z.string().optional(),
  /** The user's note on Start, told to the lead with `leadNote`; it allows one change without a card. */
  userNote: z.string().optional(),
  /** The user's own words that started this call without a card. */
  words: z.string().optional(),
});
export type PendingAgentCall = z.infer<typeof PendingAgentCallSchema> & {
  launchId: string;
};

/** `Run.pendingAgentCalls` as it stands; an unreadable column reads as none. */
export function readPendingCalls(column: string | null): PendingAgentCall[] {
  if (column === null) {
    return [];
  }
  try {
    const parsed = z
      .array(PendingAgentCallSchema)
      .safeParse(JSON.parse(column));
    return parsed.success
      ? parsed.data.map((call) => ({
          ...call,
          launchId: call.launchId ?? `pending-${call.callId}`,
        }))
      : [];
  } catch {
    return [];
  }
}

const AgentStartsSchema = z.object({
  /** The seq of the user's message a suggestion was already made on. */
  offeredOn: z.number().int().optional(),
  /** The user's words already spent on a start, newest last. */
  spent: z
    .array(
      z.object({
        rowId: z.string(),
        from: z.number().int(),
        to: z.number().int(),
      }),
    )
    .default([]),
});
export type AgentStarts = z.infer<typeof AgentStartsSchema>;

/** `Run.agentStarts` as it stands; an unreadable column reads as none. */
export function readAgentStarts(column: string | null): AgentStarts {
  if (column === null) {
    return { spent: [] };
  }
  try {
    const parsed = AgentStartsSchema.safeParse(JSON.parse(column));
    return parsed.success ? parsed.data : { spent: [] };
  } catch {
    return { spent: [] };
  }
}

const CallsPauseSchema = z.object({
  /** Calls after this row count. */
  from: z.number().int(),
  /** The user told the chat to finish without calls. */
  stopped: z.boolean().optional(),
});
export type CallsPause = z.infer<typeof CallsPauseSchema>;

/** `Run.callsPause` as it stands; an unreadable column reads as none. */
export function readCallsPause(column: string | null): CallsPause | null {
  if (column === null) {
    return null;
  }
  try {
    const parsed = CallsPauseSchema.safeParse(JSON.parse(column));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

const SnapshotMembersSchema = z.object({
  members: z.array(z.object({ id: z.string() })),
});

const SnapshotLeadSchema = SnapshotMembersSchema.extend({
  triggers: z.array(z.object({ member: z.string() })),
});

const SnapshotNamesSchema = z.object({
  members: z.array(z.object({ id: z.string(), name: z.string() })),
});

/** Every name an agent already in this chat may be called by, lower-cased: its id, its name and its saved agent's id. */
export function agentNamesHere(
  run: Pick<Run, 'teamSnapshot' | 'teamDeparted' | 'teamJoined'>,
): Set<string> {
  const left = new Set(
    readTeamDepartures(run.teamDeparted).map(({ memberId }) => memberId),
  );
  const names = readJoinedAgents(run.teamJoined).flatMap(
    ({ memberId, agentId }) =>
      left.has(memberId) || agentId === null ? [] : [agentId],
  );
  try {
    const parsed = SnapshotNamesSchema.safeParse(
      JSON.parse(run.teamSnapshot ?? 'null'),
    );
    for (const { id, name } of parsed.success ? parsed.data.members : []) {
      if (!left.has(id)) {
        names.push(id, name);
      }
    }
  } catch {
    // An unreadable copy names nobody.
  }
  return new Set(names.map((name) => name.trim().toLowerCase()));
}

/**
 * The member that leads a team run, off the run's own copy and without the
 * team schema `v1/teams` owns; null for a chat and for a copy kept as a node graph.
 */
export function leadMemberIdOf(run: Pick<Run, 'teamSnapshot'>): string | null {
  if (run.teamSnapshot === null) {
    return null;
  }
  try {
    const parsed = SnapshotLeadSchema.safeParse(JSON.parse(run.teamSnapshot));
    return parsed.success ? triggerMemberId(parsed.data) : null;
  } catch {
    return null;
  }
}

/**
 * How many agents a chat team runs beside the chat's own (its lead), the ones
 * removed while it ran left out; null for any other run. Counted off the run's
 * own copy, without the team schema `v1/teams` owns.
 */
export function chatTeamSizeOf(
  run: Pick<Run, 'teamOrigin' | 'teamSnapshot' | 'teamDeparted'>,
): number | null {
  if (!isChatTeamRun(run) || run.teamSnapshot === null) {
    return null;
  }
  let members: { id: string }[];
  try {
    const parsed = SnapshotMembersSchema.safeParse(
      JSON.parse(run.teamSnapshot),
    );
    if (!parsed.success) {
      return null;
    }
    members = parsed.data.members;
  } catch {
    return null;
  }
  const departed = new Set(
    readTeamDepartures(run.teamDeparted).map((left) => left.memberId),
  );
  return members.filter(
    (member) => member.id !== SINGLE_AGENT_NODE && !departed.has(member.id),
  ).length;
}
