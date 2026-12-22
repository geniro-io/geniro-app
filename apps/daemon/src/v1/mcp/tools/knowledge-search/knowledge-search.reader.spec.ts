import { describe, expect, it } from 'vitest';

import {
  KNOWLEDGE_SEARCH_DEFAULT,
  type KnowledgeHit,
} from '../../../knowledge/knowledge.types';
import {
  knowledgeSearchResultText,
  readKnowledgeSearchArgs,
} from './knowledge-search.reader';

const HIT: KnowledgeHit = {
  id: '1f2e3d4c-0000-4000-8000-000000000001',
  handle: 'commit-format',
  title: 'Commit format',
  whenToRead: 'Writing a commit.',
  level: 'global',
  rev: 2,
  bodyBytes: 716,
  reviewed: true,
};

describe('readKnowledgeSearchArgs', () => {
  it('takes no arguments at all, and defaults the limit', () => {
    expect(readKnowledgeSearchArgs({})).toEqual({
      ok: true,
      query: { limit: KNOWLEDGE_SEARCH_DEFAULT, status: 'active' },
    });
  });

  it('refuses a place the model names', () => {
    expect(readKnowledgeSearchArgs({ project: 'p2' }).ok).toBe(false);
  });
});

describe('knowledgeSearchResultText', () => {
  it('lists each hit and never a body', () => {
    expect(knowledgeSearchResultText({ hits: [HIT], total: 1 }, 'commit')).toBe(
      'Knowledge documents this run sees — 1 document. Unmarked ones were written or approved by the user:\n- commit-format (rev 2, global, 0.7 KB, #1f2e3d4c) — Commit format. When: Writing a commit.',
    );
  });

  it('says how many were cut', () => {
    expect(
      knowledgeSearchResultText({ hits: [HIT], total: 9 }, undefined),
    ).toContain('Showing 1 of 9.');
  });

  it('marks an unreviewed document', () => {
    expect(
      knowledgeSearchResultText(
        { hits: [{ ...HIT, reviewed: false }], total: 1 },
        undefined,
      ),
    ).toContain('0.7 KB, unreviewed, #1f2e3d4c)');
  });

  it('ends with the note saying search by meaning left knowledge to words, with or without hits', () => {
    const note =
      'Search by meaning is off for knowledge documents in Settings → Search, so only word matches are listed.';

    expect(
      knowledgeSearchResultText({ hits: [HIT], total: 1 }, 'commit', [note])
        .split('\n')
        .at(-1),
    ).toBe(note);
    expect(
      knowledgeSearchResultText({ hits: [], total: 0 }, 'x', [note]).split(
        '\n',
      ),
    ).toEqual(['No knowledge document this run sees matches "x".', note]);
  });

  it('words an empty answer by whether a query was given', () => {
    expect(knowledgeSearchResultText({ hits: [], total: 0 }, 'x')).toBe(
      'No knowledge document this run sees matches "x".',
    );
    expect(knowledgeSearchResultText({ hits: [], total: 0 }, undefined)).toBe(
      'This run sees no knowledge documents.',
    );
  });
});

describe('archived documents', () => {
  it('says the documents are archived and how to bring one back, in the line format the transcript reads', () => {
    expect(
      knowledgeSearchResultText(
        {
          hits: [
            {
              id: '1f2e3d4c-0000-4000-8000-000000000001',
              handle: 'old-guide',
              title: 'Old guide',
              whenToRead: 'Never now.',
              level: 'global',
              rev: 2,
              bodyBytes: 1024,
              reviewed: true,
            },
          ],
          total: 1,
        },
        undefined,
        [],
        'archived',
      ).split('\n'),
    ).toEqual([
      'Archived knowledge documents this run reaches — 1; no agent reads them until knowledge_manage restores one:',
      '- old-guide (rev 2, global, 1.0 KB, #1f2e3d4c) — Old guide. When: Never now.',
    ]);
    expect(
      knowledgeSearchResultText({ hits: [], total: 0 }, 'x', [], 'archived'),
    ).toBe('No archived knowledge document this run reaches matches "x".');
  });
});
