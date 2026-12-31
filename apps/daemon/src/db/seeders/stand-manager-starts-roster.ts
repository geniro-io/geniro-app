import type { EntityManager } from '@mikro-orm/sqlite';

import type { ThreadDoneRow } from '../../v1/agents/chat.types';
import type { RosterReason } from '../../v1/command-center/command-center.types';
import { CommandCenterRosterEntry } from '../../v1/command-center/entity/command-center-roster.entity';
import {
  cardText,
  THREAD_LINE_MAX_CHARS,
} from '../../v1/command-center/utils/thread-report';
import { threadRunId } from './stand-manager-starts-threads';
import { fixtureId } from './ui-fixtures.seeder';

export const MANAGER_CHAT_ID = '5eed0000-0000-4000-8000-000000000012';

export const ago = (minutes: number): Date =>
  new Date(Date.now() - minutes * 60_000);

/** What the manager's chat and its roster say about one thread. */
export interface Thread {
  key: string;
  runId: string;
  handle: string;
  title: string;
}

/** The manager's roster, handles numbered in the order threads join. */
export class Roster {
  private joined = 0;

  constructor(private readonly em: EntityManager) {}

  join(
    key: string,
    title: string,
    reason: RosterReason,
    joinedAt: Date,
    leftAt: Date | null = null,
  ): Thread {
    this.joined += 1;
    const handle = `t${this.joined}`;
    const runId = threadRunId(key);
    this.em.create(
      CommandCenterRosterEntry,
      {
        managerRunId: MANAGER_CHAT_ID,
        threadRunId: runId,
        handle,
        reason,
        note: null,
        joinedAt,
        leftAt,
        finishNewsSince: joinedAt,
      },
      { partial: true },
    );
    return { key, runId, handle, title };
  }
}

export function doneRow(
  thread: Thread,
  summary: string | null,
  extra: Partial<ThreadDoneRow> = {},
): ThreadDoneRow {
  return {
    runId: thread.runId,
    title: thread.title,
    handle: thread.handle,
    summary: cardText(summary, THREAD_LINE_MAX_CHARS),
    pullRequest: null,
    ...extra,
  };
}
