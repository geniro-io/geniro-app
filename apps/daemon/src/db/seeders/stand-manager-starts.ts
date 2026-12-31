import type { EntityManager } from '@mikro-orm/sqlite';

import { Run } from '../../v1/runs/entity/run.entity';
import { ManagerFeed } from './stand-manager-starts-feed';
import {
  writeCouponRows,
  writeForeignThreads,
  writeLaterRows,
} from './stand-manager-starts-foreign';
import { ASKING_GROUP, GROUPS } from './stand-manager-starts-groups';
import {
  writeGroup,
  writeGroupRows,
  type Writing,
  type WrittenGroup,
} from './stand-manager-starts-requests';
import {
  MANAGER_CHAT_ID,
  Roster,
  type Thread,
} from './stand-manager-starts-roster';
import { writeManagerWorld } from './stand-manager-starts-world';
import { fixtureId, type SeedItem, writeChat } from './ui-fixtures.seeder';

function writeManagerChat(
  em: EntityManager,
  cwd: string,
  items: SeedItem[],
): void {
  writeChat(em, {
    id: 'stand-command-center',
    runId: MANAGER_CHAT_ID,
    title: 'Command center',
    minutesAgo: 301,
    cwd,
    items,
    extra: { commandCenter: true },
  });
}

/** A profile has one manager chat: these scenarios write it themselves. */
function assertNoManagerChat(em: EntityManager): void {
  if (em.getUnitOfWork().getById(Run, MANAGER_CHAT_ID) !== undefined) {
    throw new Error(
      'the manager-* scenarios write the manager chat: seed one of them alone, without the other command center scenarios',
    );
  }
}

function threadOf(groups: readonly WrittenGroup[], key: string): Thread {
  for (const { threads } of groups) {
    const thread = threads.get(key);
    if (thread !== undefined) {
      return thread;
    }
  }
  throw new Error(`no seeded thread ${key}`);
}

/**
 * The command center's manager chat with the requests it started threads for:
 * every state a row of the block can take, threads it did not start, and, with
 * `asking`, a last request whose Start card still stands.
 */
export function writeManagerStarts(
  em: EntityManager,
  cwd: string,
  userDataDir: string,
  { asking }: { asking: boolean },
): void {
  assertNoManagerChat(em);
  const writing: Writing = {
    em,
    projects: writeManagerWorld(em, userDataDir),
    feed: new ManagerFeed(),
    roster: new Roster(em),
  };
  const groups: WrittenGroup[] = [];
  for (const spec of GROUPS) {
    const written = writeGroup(writing, spec);
    groups.push(written);
    if (spec.ownRows) {
      writeCouponRows(writing, threadOf([written], 'coupons'), spec.minutesAgo);
    }
  }
  const exported = writeForeignThreads(writing);
  writeLaterRows(
    writing,
    threadOf(groups, 'coupons'),
    threadOf(groups, 'price-check'),
    exported,
  );
  if (asking) {
    groups.push(writeGroup(writing, ASKING_GROUP));
  }
  writeManagerChat(em, cwd, writing.feed.items);
  writeGroupRows(em, groups);
}

/** A manager nobody has written to yet, with the same projects and agents. */
export function writeManagerEmpty(
  em: EntityManager,
  cwd: string,
  userDataDir: string,
): void {
  assertNoManagerChat(em);
  writeManagerWorld(em, userDataDir);
  writeManagerChat(em, cwd, []);
}
