import { describe, expect, it } from 'vitest';

import { listChatsQuerySchema } from '../dto/chat.dto';
import { runListPageOf } from './run-list-page';

describe('runListPageOf', () => {
  it('names no page for a query that asks for none', () => {
    expect(runListPageOf(listChatsQuerySchema.parse({ scope: 'all' }))).toEqual(
      {},
    );
  });

  it('reads the limit, the cursor and the one run off a query string', () => {
    const page = runListPageOf(
      listChatsQuerySchema.parse({
        scope: 'archived',
        limit: '50',
        beforeCreatedAt: '2026-10-01T10:00:00.000Z',
        beforeId: 'run-9',
        runId: 'run-3',
      }),
    );

    expect(page).toEqual({
      limit: 50,
      before: {
        createdAt: new Date('2026-10-01T10:00:00.000Z'),
        id: 'run-9',
      },
      runId: 'run-3',
    });
  });

  it('reads the activity window, keeping the offset the caller wrote', () => {
    const page = runListPageOf(
      listChatsQuerySchema.parse({
        activeSince: '2026-11-16T00:00:00+03:00',
        activeUntil: '2026-11-17T00:00:00.000Z',
      }),
    );

    expect(page).toEqual({
      active: {
        since: new Date('2026-11-15T21:00:00.000Z'),
        until: new Date('2026-11-17T00:00:00.000Z'),
      },
    });
  });

  it.each([
    ['at', '2026-11-16T00:00:00.000Z'],
    ['before', '2026-11-15T00:00:00.000Z'],
  ])('refuses a window that ends %s its start', (_label, until) => {
    expect(
      listChatsQuerySchema.safeParse({
        activeSince: '2026-11-16T00:00:00.000Z',
        activeUntil: until,
      }).success,
    ).toBe(false);
  });

  it('reads the cursor of a page ordered by activity', () => {
    const page = runListPageOf(
      listChatsQuerySchema.parse({
        order: 'activity',
        beforeActivityAt: '2026-10-01T10:00:00.000Z',
        beforeId: 'run-9',
      }),
    );

    expect(page).toEqual({
      byActivity: {
        before: { at: new Date('2026-10-01T10:00:00.000Z'), id: 'run-9' },
      },
    });
  });

  it.each([
    { order: 'activity', beforeCreatedAt: '2026-10-01T10:00:00.000Z' },
    { beforeActivityAt: '2026-10-01T10:00:00.000Z' },
  ])('refuses a cursor of the other order: %o', (query) => {
    expect(
      listChatsQuerySchema.safeParse({ ...query, beforeId: 'run-9' }).success,
    ).toBe(false);
  });

  it('refuses half a cursor', () => {
    expect(
      listChatsQuerySchema.safeParse({
        beforeCreatedAt: '2026-10-01T10:00:00.000Z',
      }).success,
    ).toBe(false);
    expect(listChatsQuerySchema.safeParse({ beforeId: 'run-9' }).success).toBe(
      false,
    );
  });
});
