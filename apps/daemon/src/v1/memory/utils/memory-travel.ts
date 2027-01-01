import { z } from 'zod';

import {
  idSchema,
  type MarkedRow,
  markOf,
} from '../../machines/utils/given-rows';
import { AgentKindSchema } from '../../runs/runs.types';
import { Memory } from '../entity/memory.entity';
import {
  MEMORY_ACTOR_KINDS,
  MEMORY_MARK_VERDICTS,
  MEMORY_STATUSES,
  MEMORY_TYPES,
} from '../memory.types';
import { markPaths } from './memory-row-stamp';

const dateSchema = z.iso.datetime().nullable();
const nameSchema = z.string().max(500).nullable();

/** An entry as it goes to a machine and comes back. */
export const TravellingMemorySchema = z.object({
  id: idSchema,
  handle: z.number().int().min(1).max(999_999_999),
  title: z.string().max(2_000),
  body: z.string().max(100_000),
  type: z.enum(MEMORY_TYPES),
  statesRule: z.boolean().nullable(),
  projectId: nameSchema,
  teamSlug: nameSchema,
  status: z.enum(MEMORY_STATUSES),
  rev: z.number().int().min(1),
  forgetReason: z.string().max(2_000).nullable(),
  sourceActor: z.enum(MEMORY_ACTOR_KINDS),
  sourceAgentKind: AgentKindSchema.nullable(),
  sourceModel: nameSchema,
  sourceRunId: nameSchema,
  approvedAt: dateSchema,
  promotedAt: dateSchema,
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  lastUsedAt: dateSchema,
});
export type TravellingMemory = z.infer<typeof TravellingMemorySchema>;

/** What an agent there said of an entry. */
export const TravellingMarkSchema = z.object({
  id: z.uuid(),
  memoryId: idSchema,
  threadId: z.string().max(200),
  runId: z.string().max(200),
  memberId: nameSchema,
  verdict: z.enum(MEMORY_MARK_VERDICTS),
  reason: z.string().max(2_000),
  agentKind: AgentKindSchema.nullable(),
  model: nameSchema,
  at: z.iso.datetime(),
});
export type TravellingMark = z.infer<typeof TravellingMarkSchema>;

/** Entries by id. */
export type MarkedMemories = ReadonlyMap<string, MarkedRow<TravellingMemory>>;

export function travelling(row: Memory): TravellingMemory {
  return {
    id: row.id,
    handle: row.handle,
    title: row.title,
    body: row.body,
    type: row.type,
    statesRule: row.statesRule,
    projectId: row.projectId,
    teamSlug: row.teamSlug,
    status: row.status,
    rev: row.rev,
    forgetReason: row.forgetReason,
    sourceActor: row.sourceActor,
    sourceAgentKind: row.sourceAgentKind,
    sourceModel: row.sourceModel,
    sourceRunId: row.sourceRunId,
    approvedAt: row.approvedAt?.toISOString() ?? null,
    promotedAt: row.promotedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
  };
}

/** The entry as a machine keeps it, whole. */
export function arrived(row: TravellingMemory): Memory {
  const dateOf = (at: string | null) => (at === null ? null : new Date(at));
  const kept = Object.assign(new Memory(), row, {
    approvedAt: dateOf(row.approvedAt),
    promotedAt: dateOf(row.promotedAt),
    lastUsedAt: dateOf(row.lastUsedAt),
    createdAt: new Date(row.createdAt),
    updatedAt: new Date(row.updatedAt),
  });
  markPaths(kept);
  return kept;
}

/** What the entry says, apart from how it is reviewed: only a change of it is a change of the text. */
function saidBy(row: TravellingMemory): string {
  return markOf([
    row.title,
    row.body,
    row.type,
    row.projectId,
    row.teamSlug,
    row.status === 'forgotten',
  ]);
}

export function memoryMark(row: TravellingMemory): string {
  return `${saidBy(row)}.${markOf([
    row.handle,
    row.rev,
    row.status,
    row.statesRule,
    row.sourceActor,
    row.approvedAt === null,
    row.promotedAt === null,
  ])}`;
}

/** Whether the entry still says what it said when it was marked so. */
export function saysAsMarked(row: TravellingMemory, mark: string): boolean {
  return mark.split('.')[0] === saidBy(row);
}

export function markedMemory(row: Memory): MarkedRow<TravellingMemory> {
  const out = travelling(row);
  return { row: out, mark: memoryMark(out) };
}
