import { z } from 'zod';

import {
  idSchema,
  type MarkedRow,
  markOf,
} from '../../machines/utils/given-rows';
import { AgentKindSchema } from '../../runs/runs.types';
import { KnowledgeDocument } from '../entity/knowledge-document.entity';
import {
  KNOWLEDGE_ACTOR_KINDS,
  KNOWLEDGE_BODY_MAX_BYTES,
  KNOWLEDGE_STATUSES,
} from '../knowledge.types';

const dateSchema = z.iso.datetime().nullable();
const nameSchema = z.string().max(500).nullable();
const textShape = {
  title: z.string().max(2_000),
  whenToRead: z.string().max(3_000),
  body: z.string().max(KNOWLEDGE_BODY_MAX_BYTES),
};
const authorShape = {
  sourceRunId: nameSchema,
  sourceAgentKind: AgentKindSchema.nullable(),
  sourceModel: nameSchema,
};

/** A document as it goes to a machine and comes back. */
export const TravellingDocumentSchema = z.object({
  id: idSchema,
  handle: z.string().min(1).max(200),
  placeKey: z.string().min(1).max(500),
  projectId: nameSchema,
  teamSlug: nameSchema,
  ...textShape,
  status: z.enum(KNOWLEDGE_STATUSES),
  rev: z.number().int().min(0),
  approvedAt: dateSchema,
  searchOnly: z.boolean(),
  sourceActor: z.enum(KNOWLEDGE_ACTOR_KINDS),
  ...authorShape,
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  lastReadAt: dateSchema,
  reason: z
    .string()
    .max(2_000)
    .nullable()
    .describe('Why its last version was written'),
});
export type TravellingDocument = z.infer<typeof TravellingDocumentSchema>;

/** A change an agent there proposes, waiting for the user. */
export const TravellingProposalSchema = z.object({
  id: idSchema,
  documentId: idSchema,
  ...textShape,
  ...authorShape,
  reason: z.string().max(2_000).nullable(),
});
export type TravellingProposal = z.infer<typeof TravellingProposalSchema>;

/** Documents by id. */
export type MarkedDocuments = ReadonlyMap<
  string,
  MarkedRow<TravellingDocument>
>;

export function travelling(
  row: KnowledgeDocument,
  reason: string | null,
): TravellingDocument {
  return {
    id: row.id,
    handle: row.handle,
    placeKey: row.placeKey,
    projectId: row.projectId,
    teamSlug: row.teamSlug,
    title: row.title,
    whenToRead: row.whenToRead,
    body: row.body,
    status: row.status,
    rev: row.rev,
    approvedAt: row.approvedAt?.toISOString() ?? null,
    searchOnly: row.searchOnly,
    sourceActor: row.sourceActor,
    sourceRunId: row.sourceRunId,
    sourceAgentKind: row.sourceAgentKind,
    sourceModel: row.sourceModel,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    lastReadAt: row.lastReadAt?.toISOString() ?? null,
    reason,
  };
}

/** The document as a machine keeps it, whole. */
export function arrived({
  reason: _reason,
  ...row
}: TravellingDocument): KnowledgeDocument {
  const dateOf = (at: string | null) => (at === null ? null : new Date(at));
  return Object.assign(new KnowledgeDocument(), row, {
    bodyBytes: Buffer.byteLength(row.body, 'utf8'),
    approvedAt: dateOf(row.approvedAt),
    lastReadAt: dateOf(row.lastReadAt),
    createdAt: new Date(row.createdAt),
    updatedAt: new Date(row.updatedAt),
  });
}

/** What the document says and where it stands, apart from how it is reviewed. */
function saidBy(row: TravellingDocument): string {
  return markOf([
    row.title,
    row.whenToRead,
    row.body,
    row.placeKey,
    row.handle,
    row.status === 'archived',
  ]);
}

function documentMark(row: TravellingDocument): string {
  return `${saidBy(row)}.${markOf([
    row.rev,
    row.status,
    row.approvedAt === null,
    row.searchOnly,
    row.sourceActor,
  ])}`;
}

/** Whether the document still says what it said when it was marked so. */
export function saysAsMarked(row: TravellingDocument, mark: string): boolean {
  return mark.split('.')[0] === saidBy(row);
}

export function markedDocument(
  row: KnowledgeDocument,
  reason: string | null = null,
): MarkedRow<TravellingDocument> {
  const out = travelling(row, reason);
  return { row: out, mark: documentMark(out) };
}
