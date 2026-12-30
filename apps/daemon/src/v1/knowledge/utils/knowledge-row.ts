import type { KnowledgeDocument } from '../entity/knowledge-document.entity';
import { KnowledgeRevision } from '../entity/knowledge-revision.entity';
import type { KnowledgeActor, KnowledgeText } from '../knowledge.types';

export function copyText(row: KnowledgeDocument, text: KnowledgeText): void {
  row.title = text.title.trim();
  row.whenToRead = text.whenToRead.trim();
  row.body = text.body.trim();
  row.bodyBytes = Buffer.byteLength(row.body, 'utf8');
}

/** Provenance as both rows carry it. */
interface KnowledgeSourceColumns {
  sourceActor: KnowledgeDocument['sourceActor'];
  sourceRunId: string | null;
  sourceAgentKind: KnowledgeDocument['sourceAgentKind'];
  sourceModel: string | null;
}

export function sourceOf(actor: KnowledgeActor): KnowledgeSourceColumns {
  return !('runId' in actor)
    ? {
        sourceActor: actor.kind,
        sourceRunId: null,
        sourceAgentKind: null,
        sourceModel: null,
      }
    : {
        sourceActor: actor.kind,
        sourceRunId: actor.runId,
        sourceAgentKind: actor.agentKind,
        sourceModel: actor.model,
      };
}

export function stampSource(
  row: KnowledgeSourceColumns,
  source: KnowledgeSourceColumns,
): void {
  row.sourceActor = source.sourceActor;
  row.sourceRunId = source.sourceRunId;
  row.sourceAgentKind = source.sourceAgentKind;
  row.sourceModel = source.sourceModel;
}

export function revisionOf(
  base: { id: string; handle: string; rev: number; placeKey: string },
  text: KnowledgeText,
  actor: KnowledgeActor,
  reason: string | null,
  status: KnowledgeRevision['status'],
  rev: number | null,
  approved = false,
): KnowledgeRevision {
  const body = text.body.trim();
  const revision = new KnowledgeRevision();
  revision.documentId = base.id;
  revision.handle = base.handle;
  revision.baseRev = base.rev;
  revision.placeKey = base.placeKey;
  revision.status = status;
  revision.rev = rev;
  revision.title = text.title.trim();
  revision.whenToRead = text.whenToRead.trim();
  revision.body = body;
  revision.bodyBytes = Buffer.byteLength(body, 'utf8');
  revision.reason = reason;
  revision.sourceMemberId = 'memberId' in actor ? actor.memberId : null;
  revision.decidedAt = status === 'applied' ? new Date() : null;
  revision.approvedAt = approved || actor.kind === 'user' ? new Date() : null;
  Object.assign(revision, sourceOf(actor));
  return revision;
}
