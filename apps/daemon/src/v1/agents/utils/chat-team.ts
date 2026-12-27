import { z } from 'zod';

import type { Run } from '../../runs/entity/run.entity';
import { SINGLE_AGENT_NODE } from '../chat.types';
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

/** One saved agent that joined a run while it ran (`Run.teamJoined`). */
export const RunJoinedAgentSchema = z.object({
  memberId: z.string(),
  agentId: z.string(),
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

/** A call a plain chat made and geniro accepted, waiting for the chat's turn to end (`Run.pendingAgentCalls`). */
export const PendingAgentCallSchema = z.object({
  callId: z.string(),
  agentId: z.string(),
  name: z.string(),
  title: z.string(),
  message: z.string(),
  mode: z.enum(['sync', 'async', 'fire_and_forget']),
  folder: z.string().optional(),
  member: z.number().int().optional(),
  /** What the last end of a turn found in the way, as the chat was told. */
  waitsFor: z.string().optional(),
});
export type PendingAgentCall = z.infer<typeof PendingAgentCallSchema>;

/** `Run.pendingAgentCalls` as it stands; an unreadable column reads as none. */
export function readPendingCalls(column: string | null): PendingAgentCall[] {
  if (column === null) {
    return [];
  }
  try {
    const parsed = z
      .array(PendingAgentCallSchema)
      .safeParse(JSON.parse(column));
    return parsed.success ? parsed.data : [];
  } catch {
    return [];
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
