import { describe, expect, it } from 'vitest';

import type { PublishedArtifact } from '../chats/published-artifact';
import { orderedPages } from './inbox-card-parts';

const page = (artifactId: string): PublishedArtifact => ({
  artifactId,
  version: 1,
  title: artifactId,
  summary: null,
  key: 'k',
  kind: null,
});

const ids = (pages: readonly PublishedArtifact[]): string[] =>
  pages.map((entry) => entry.artifactId);

describe('orderedPages', () => {
  const listing = [page('newest'), page('middle'), page('oldest')];

  it('puts the main page first and keeps the rest in listing order', () => {
    expect(ids(orderedPages(listing, 'oldest'))).toEqual([
      'oldest',
      'newest',
      'middle',
    ]);
  });

  it('keeps the listing as it is when the main page is already first', () => {
    expect(ids(orderedPages(listing, 'newest'))).toEqual([
      'newest',
      'middle',
      'oldest',
    ]);
  });

  it('reorders nothing for a main page the listing does not hold, or none', () => {
    expect(ids(orderedPages(listing, 'gone'))).toEqual(ids(listing));
    expect(ids(orderedPages(listing, null))).toEqual(ids(listing));
  });
});
