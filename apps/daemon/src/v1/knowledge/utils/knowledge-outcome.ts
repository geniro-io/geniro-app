import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@packages/common';

import type {
  KnowledgeDocumentDto,
  KnowledgeHeadDto,
  KnowledgeManageOutcome,
  KnowledgeRefusal,
  KnowledgeWriteOutcome,
} from '../knowledge.types';

const STALE_REASON =
  'the document changed since it was read — reload it and try again';

/** The HTTP error a refusal is. */
export function refusalError(refusal: KnowledgeRefusal): Error {
  switch (refusal.code) {
    case 'NOT_FOUND':
      return new NotFoundException('KNOWLEDGE_NOT_FOUND', refusal.reason);
    case 'HANDLE_TAKEN':
    case 'KNOWLEDGE_CHANGED':
    case 'PROPOSAL_STALE':
    case 'PROPOSAL_MOVED':
    case 'TOO_MANY_PROPOSALS':
      return new ConflictException(refusal.code, refusal.reason);
    default:
      return new BadRequestException(refusal.code, refusal.reason);
  }
}

/** What a user's step did, or the HTTP error its refusal is. */
function writtenOrThrow(
  outcome: KnowledgeManageOutcome,
): Extract<KnowledgeManageOutcome, { kind: 'done' | 'unchanged' }> {
  if (outcome.kind === 'refused') {
    throw refusalError(outcome);
  }
  if (outcome.kind === 'stale') {
    throw new ConflictException('KNOWLEDGE_STALE', STALE_REASON);
  }
  return outcome;
}

/** Whether this delete took the document, false when it was already gone, or the HTTP error its refusal is. */
export function deletedOrThrow(outcome: KnowledgeManageOutcome): {
  deleted: boolean;
} {
  return { deleted: writtenOrThrow(outcome).kind === 'done' };
}

/** The document a user's move left, or the HTTP error its refusal is. */
export function movedHeadOrThrow(
  outcome: KnowledgeManageOutcome,
): KnowledgeHeadDto {
  const head = firstHeadOf(writtenOrThrow(outcome));
  if (head === null) {
    throw new NotFoundException('KNOWLEDGE_NOT_FOUND', 'no document');
  }
  return head;
}

/** The document a user's write produced, or the HTTP error its refusal is. */
export function savedDocumentOrThrow(
  outcome: KnowledgeWriteOutcome | KnowledgeRefusal,
): KnowledgeDocumentDto {
  if (outcome.kind === 'applied') {
    return outcome.document;
  }
  if (outcome.kind === 'stale') {
    throw new ConflictException('KNOWLEDGE_STALE', STALE_REASON);
  }
  if (outcome.kind === 'proposed') {
    throw new ConflictException(
      'KNOWLEDGE_PROPOSED',
      'the write is waiting on review',
    );
  }
  throw refusalError(outcome);
}

/** The one document a step named, as it stands after it. */
export function firstHeadOf(
  outcome: Exclude<KnowledgeManageOutcome, KnowledgeRefusal>,
): KnowledgeHeadDto | null {
  switch (outcome.kind) {
    case 'stale':
      return outcome.document;
    case 'unchanged':
      return outcome.documents[0] ?? null;
    case 'done':
      return outcome.documents[0]?.head ?? null;
  }
}
