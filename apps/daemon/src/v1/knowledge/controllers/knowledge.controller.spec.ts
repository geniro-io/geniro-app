import { ConflictException, NotFoundException } from '@packages/common';
import { describe, expect, it, vi } from 'vitest';

import { ownStore } from '../../machines/__tests__/own-store';
import { KnowledgeSearchArgsSchema } from '../../mcp/tools/knowledge-search/knowledge-search.reader';
import {
  KNOWLEDGE_QUERY_MAX_CHARS,
  type KnowledgeDocumentDto,
  type KnowledgeRefusal,
  KnowledgeRunSearchQuerySchema,
} from '../knowledge.types';
import type { KnowledgeService } from '../services/knowledge.service';
import { KnowledgeController } from './knowledge.controller';

const DOC = { id: 'd1', handle: 'guide' } as KnowledgeDocumentDto;
const refusal = (code: KnowledgeRefusal['code']): KnowledgeRefusal => ({
  kind: 'refused',
  code,
  reason: 'no',
});

function controller(service: Partial<KnowledgeService>): KnowledgeController {
  return new KnowledgeController(
    ownStore(service) as unknown as KnowledgeService,
  );
}

const PATCH = { rev: 1, title: 'T', whenToRead: 'W', body: 'B' };

describe('KnowledgeController', () => {
  it('answers a stale edit with 409 KNOWLEDGE_STALE', async () => {
    const subject = controller({
      edit: vi.fn(async () => ({ kind: 'stale' as const, current: DOC })),
    });

    await expect(subject.update('d1', PATCH)).rejects.toMatchObject({
      errorCode: 'KNOWLEDGE_STALE',
    });
    await expect(subject.update('d1', PATCH)).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('answers a taken handle and a stale proposal with 409', async () => {
    for (const code of [
      'HANDLE_TAKEN',
      'PROPOSAL_STALE',
      'PROPOSAL_MOVED',
    ] as const) {
      const subject = controller({
        approve: vi.fn(async () => refusal(code)),
      });
      await expect(subject.approve('r1', {})).rejects.toBeInstanceOf(
        ConflictException,
      );
    }
  });

  it('answers a delete of a document that changed since it was shown with 409, never as deleted', async () => {
    const shown = { rev: 1, place: 'global', handle: 'guide', indexed: true };
    const outcomes = [
      { kind: 'stale' as const, document: DOC },
      refusal('KNOWLEDGE_CHANGED'),
    ];
    for (const outcome of outcomes) {
      const subject = controller({
        archiveAndDelete: vi.fn(async () => outcome),
      });
      await expect(subject.archiveAndDelete('d1', shown)).rejects.toMatchObject(
        {
          errorCode:
            outcome.kind === 'stale' ? 'KNOWLEDGE_STALE' : 'KNOWLEDGE_CHANGED',
        },
      );
    }
  });

  it('says of a document that was gone already that this delete did not take it', async () => {
    const shown = { rev: 1, place: 'global', handle: 'guide', indexed: true };
    const outcomes = [
      [{ kind: 'done' as const, documents: [], deleted: true }, true],
      [{ kind: 'unchanged' as const, documents: [], gone: ['d1'] }, false],
    ] as const;
    for (const [outcome, deleted] of outcomes) {
      const answer = async () => ({ ...outcome, documents: [] });
      const subject = controller({
        archiveAndDelete: answer as never,
        remove: answer as never,
      });
      await expect(subject.archiveAndDelete('d1', shown)).resolves.toEqual({
        deleted,
      });
      await expect(subject.remove('d1')).resolves.toEqual({ deleted });
    }
  });

  it('answers what is not there with 404', async () => {
    const subject = controller({
      get: vi.fn(async () => null),
      revision: vi.fn(async () => null),
      exportMarkdown: vi.fn(async () => null),
      remove: vi.fn(async () => refusal('NOT_FOUND')),
    });

    await expect(subject.read('d1')).rejects.toBeInstanceOf(NotFoundException);
    await expect(subject.revision('r1')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await expect(subject.export({ id: 'd1' })).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await expect(subject.remove('d1')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('returns the document a write produced', async () => {
    const subject = controller({
      create: vi.fn(async () => ({
        kind: 'applied' as const,
        document: DOC,
        created: true,
      })),
    });

    await expect(
      subject.create({ place: 'global', ...PATCH }),
    ).resolves.toEqual(DOC);
  });

  it('searches for a run with the query the run’s own tool accepts', () => {
    const longest = 'x'.repeat(KNOWLEDGE_QUERY_MAX_CHARS);
    const runSearch = vi.fn(async () => ({ documents: [] }));
    void controller({ runSearch }).runSearch('run-1', {
      q: longest,
      status: 'archived',
    });

    expect(runSearch).toHaveBeenCalledExactlyOnceWith(
      'run-1',
      longest,
      'archived',
    );
    expect(
      KnowledgeRunSearchQuerySchema.safeParse({ q: longest }).success,
    ).toBe(true);
    expect(
      KnowledgeSearchArgsSchema.safeParse({ query: `${longest}x` }).success,
    ).toBe(false);
    expect(
      KnowledgeRunSearchQuerySchema.safeParse({ q: `${longest}x` }).success,
    ).toBe(false);
  });
});
