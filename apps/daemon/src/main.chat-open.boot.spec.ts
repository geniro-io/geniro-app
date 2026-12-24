import type { ChildProcess } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  bootDaemon,
  NO_CLOCK_LIMIT,
  seedProfile,
  stopDaemon,
} from './__tests__/boot-daemon';
import {
  LARGE_TEAM_TRANSCRIPT,
  LARGE_TEAM_WORKTREES,
  largeTeamWorktree,
} from './db/seeders/stand-scenarios.seeder';
import { fixtureId } from './db/seeders/ui-fixtures.seeder';
import { DAEMON_STOP_CAUSE_NAME, type DaemonInfo } from './utils/handshake';

/**
 * Opens a long team thread on a cold daemon the way the desktop app does: the
 * worktree check of the repository's newer worktrees and the reads the first
 * paint waits on, sent together.
 */

const RUN_ID = fixtureId(LARGE_TEAM_TRANSCRIPT);
/** The desktop app's first page (`DEFAULT_HISTORY_PAGE_SIZE`). */
const FIRST_PAGE = 1000;
/** Worktrees of the repository the thread never names; with the named ones, 48 in all. */
const OTHER_WORKTREES = 36;
const OPEN_BUDGET_MS = 1000;
/**
 * On a machine too loaded for the budget to mean anything, the open may take
 * at most this many warm opens of the same thread.
 */
const LOADED_OPEN_RATIO = 10;
const WARM_OPENS = 5;

let child: ChildProcess | undefined;
let userData: string;
let repo: string;
let info: DaemonInfo;
let stopNoteLeftBySeed: boolean;

/** Resolves when the whole answer has arrived, with its body. */
async function send(
  path: string,
  init?: RequestInit,
): Promise<{ at: number; body: unknown }> {
  const res = await fetch(`http://${info.host}:${info.port}${path}`, {
    ...init,
    headers: {
      authorization: `Bearer ${info.token}`,
      ...(init?.body === undefined
        ? {}
        : { 'content-type': 'application/json' }),
    },
  });
  const text = await res.text();
  expect(res.status, `${path}: ${text.slice(0, 300)}`).toBe(200);
  return { at: performance.now(), body: JSON.parse(text) as unknown };
}

/** How long the slowest of the first paint's reads took to answer. */
async function openThread(): Promise<number> {
  const started = performance.now();
  const answered = await Promise.all([
    send(`/v1/chats/${RUN_ID}/items?limit=${FIRST_PAGE}&conversation=root`),
    send(`/v1/chats/${RUN_ID}/state`),
    send(`/v1/teams/runs/${RUN_ID}/nodes`),
  ]);
  return Math.max(...answered.map(({ at }) => at)) - started;
}

const namedWorktrees = (): string[] =>
  Array.from({ length: LARGE_TEAM_WORKTREES }, (_, n) =>
    largeTeamWorktree(repo, n),
  );

async function checkWorktrees(): Promise<unknown> {
  const paths = [
    ...namedWorktrees(),
    ...Array.from(
      { length: OTHER_WORKTREES },
      (_, n) => `${repo}/.claude/worktrees/cw-${n + 1}-fresh`,
    ),
  ];
  return (
    await send(`/v1/chats/${RUN_ID}/named-paths`, {
      method: 'POST',
      body: JSON.stringify({ paths }),
    })
  ).body;
}

beforeAll(async () => {
  userData = realpathSync(
    mkdtempSync(join(tmpdir(), 'geniro-chat-open-spec-')),
  );
  repo = join(userData, 'repo');
  mkdirSync(repo);
  const stopNote = join(userData, DAEMON_STOP_CAUSE_NAME);
  writeFileSync(stopNote, 'restart');
  seedProfile(userData, ['large-team-transcript'], repo);
  stopNoteLeftBySeed = existsSync(stopNote);
  rmSync(stopNote, { force: true });
  ({ child, info } = await bootDaemon(userData));
}, NO_CLOCK_LIMIT);

afterAll(async () => {
  if (child !== undefined) {
    await stopDaemon(child);
  }
  rmSync(userData, { recursive: true, force: true });
}, NO_CLOCK_LIMIT);

describe('seeding a profile a planned restart stopped', () => {
  it('drops the stop note, so the boot cannot continue the running fixture chat', () => {
    expect(stopNoteLeftBySeed).toBe(false);
  });
});

describe('opening a 20 000-row team thread on a cold daemon', () => {
  it('answers the first page within a second while the worktree check of 48 folders runs', async () => {
    const check = checkWorktrees();
    const withCheck = await openThread();
    expect(await check).toEqual({ named: namedWorktrees() });

    const warm: number[] = [];
    for (let open = 0; open < WARM_OPENS; open += 1) {
      warm.push(await openThread());
    }
    const budget = Math.max(
      OPEN_BUDGET_MS,
      LOADED_OPEN_RATIO * Math.max(...warm),
    );
    expect(
      withCheck,
      `first page ${withCheck.toFixed(0)} ms with the check, warm opens ${warm.map((ms) => ms.toFixed(0)).join(', ')} ms`,
    ).toBeLessThan(budget);
  }, 60_000);
});
