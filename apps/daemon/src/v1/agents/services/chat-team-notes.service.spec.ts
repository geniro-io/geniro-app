import type { EntityManager } from '@mikro-orm/sqlite';
import { NotFoundException } from '@packages/common';
import { describe, expect, it } from 'vitest';

import type { ItemDao } from '../dao/item.dao';
import type { RunDao } from '../dao/run.dao';
import { ChatTeamNotesService } from './chat-team-notes.service';
import { PullRequestStandings } from './pull-request-standings';

const PULL_REQUESTS = JSON.stringify([
  {
    owner: 'acme',
    repo: 'web',
    number: 971,
    url: 'https://github.com/acme/web/pull/971',
    seq: 1,
  },
]);

interface Row {
  seq: number;
  payload: string;
  createdAt: Date;
}

/** JSON TEXT, as the `payload` column hands it back — see the artifacts spec. */
function row(seq: number, payload: unknown): Row {
  return {
    seq,
    payload: typeof payload === 'string' ? payload : JSON.stringify(payload),
    createdAt: new Date(seq * 1000),
  };
}

function note(
  kind: string,
  text: string,
  extra: Record<string, unknown> = {},
): Record<string, unknown> {
  return { kind, text, nodeId: 'engineer', conversationId: null, ...extra };
}

/** Rows oldest first, exactly as `ItemDao.teamNoteRows` orders them. */
function build(
  rows: Row[],
  runExists = true,
  standings = new PullRequestStandings(),
): ChatTeamNotesService {
  const em = { fork: () => em } as unknown as EntityManager;
  const runDao = {
    outcomeContextOf: () =>
      Promise.resolve(
        runExists
          ? { pullRequests: PULL_REQUESTS, touchedPullRequests: null }
          : null,
      ),
  } as unknown as RunDao;
  const itemDao = {
    teamNoteRows: () => Promise.resolve(rows),
  } as unknown as ItemDao;
  return new ChatTeamNotesService(em, runDao, itemDao, standings);
}

describe('ChatTeamNotesService', () => {
  it('lists every note newest first, a superseded one kept and marked by its replacement', async () => {
    const { notes } = await build([
      row(10, note('decision', 'use REST')),
      row(
        20,
        note('fact', 'CI is ubuntu-22.04', {
          callId: 'call-2',
          conversationId: 'call-2',
        }),
      ),
      row(30, note('decision', 'use gRPC', { supersedes: 10 })),
    ]).read('run');

    expect(notes.map((n) => [n.seq, n.supersedes, n.supersededBy])).toEqual([
      [30, 10, null],
      [20, null, null],
      [10, null, 30],
    ]);
    expect(notes[1]).toMatchObject({
      kind: 'fact',
      callId: 'call-2',
      conversationId: 'call-2',
      createdAt: new Date(20_000).toISOString(),
    });
  });

  it('leaves out a row whose payload is not a team note, keeping the rest', async () => {
    const { notes } = await build([
      row(10, note('fact', 'kept')),
      row(20, { kind: 'progress', text: 'step 3 done' }),
      row(30, 'not json'),
    ]).read('run');

    expect(notes.map((n) => n.text)).toEqual(['kept']);
  });

  it('marks a pointer whose pull request was merged since, keeps it listed, and drops it from the sheet', async () => {
    const standings = new PullRequestStandings();
    const rows = [
      row(10, note('pointer', 'shots in /tmp', { subject: 'pr:971' })),
      row(20, note('pointer', 'port 47625', { subject: 'stand:fix' })),
    ];
    const before = await build(rows, true, standings).read('run');
    expect(before.notes.map((n) => n.settled)).toEqual([null, null]);
    expect(before.sheet.map((line) => line.subject)).toEqual([
      'stand:fix',
      'pr:acme/web#971',
    ]);
    const due = standings.due();
    expect(due.map((ref) => ref.number)).toEqual([971]);

    standings.report([
      {
        pullRequest: due[0]!,
        standing: {
          state: 'merged',
          draft: false,
          checks: null,
          endedAt: new Date(15_000).toISOString(),
        },
      },
    ]);
    const after = await build(rows, true, standings).read('run');
    expect(after.notes.map((n) => [n.seq, n.settled])).toEqual([
      [20, null],
      [10, 'merged'],
    ]);
    expect(
      after.sheet.map((line) => [line.subject, line.pointers.length]),
    ).toEqual([
      ['stand:fix', 1],
      ['pr:acme/web#971', 0],
    ]);
  });

  it('refuses a run that does not exist', async () => {
    await expect(build([], false).read('gone')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});
