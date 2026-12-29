import { describe, expect, it } from 'vitest';

import { inHeldOrder, type LibraryEntry } from './library-order';

const team = (slug: string, updatedAt: string): LibraryEntry => ({
  slug,
  name: slug,
  description: null,
  memberCount: 1,
  stageCount: 0,
  agentCounts: [],
  portrait: [],
  updatedAt,
  projectId: null,
  basedOn: null,
  insteadOf: null,
});
const broken = (slug: string, updatedAt: string): LibraryEntry => ({
  slug,
  name: slug,
  path: `/data/teams/${slug}.team.yaml`,
  nameUsable: true,
  reason: 'members: Required',
  updatedAt,
});
const slugs = (entries: readonly LibraryEntry[]): string[] =>
  entries.map((entry) => entry.slug);

describe('the order of the team library', () => {
  it('stands last changed first with nothing held, whether a file loads or not', () => {
    const { entries } = inHeldOrder(
      [
        team('b', '2026-09-01T00:00:00.000Z'),
        team('a', '2026-09-01T00:00:00.000Z'),
        team('first', '2026-09-09T00:00:00.000Z'),
        broken('middle', '2026-09-05T00:00:00.000Z'),
      ],
      [],
    );
    expect(slugs(entries)).toEqual(['first', 'middle', 'a', 'b']);
  });

  it('keeps every held place over a later write, and puts a new file last', () => {
    const { entries } = inHeldOrder(
      [
        team('new', '2026-09-20T00:00:00.000Z'),
        broken('b', '2026-09-10T00:00:00.000Z'),
        team('a', '2026-09-01T00:00:00.000Z'),
      ],
      ['a', 'b'],
    );
    expect(slugs(entries)).toEqual(['a', 'b', 'new']);
  });

  it('gives a file that was gone its place back', () => {
    const a = team('a', '2026-09-01T00:00:00.000Z');
    const b = team('b', '2026-09-02T00:00:00.000Z');
    const gone = inHeldOrder([b], ['a', 'b']);
    expect(slugs(gone.entries)).toEqual(['b']);
    expect(slugs(inHeldOrder([a, b], gone.order).entries)).toEqual(['a', 'b']);
  });

  it('draws a file both lists answered once', () => {
    const { entries } = inHeldOrder(
      [
        team('a', '2026-09-01T00:00:00.000Z'),
        broken('a', '2026-09-01T00:00:00.000Z'),
      ],
      [],
    );
    expect(slugs(entries)).toEqual(['a']);
  });
});
