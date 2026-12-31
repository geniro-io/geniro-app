import { createContext } from 'react';

import type { LessonDocumentsReader } from '../components/lessons-card';
import {
  NearDuplicateError,
  nearDuplicateHandles,
} from '../components/use-memory-editor';
import type { DaemonApis } from '../daemon-api';
import { describeDaemonError } from '../daemon-api';
import { LIST_LIMIT } from '../knowledge/use-knowledge';
import { readPagesTo } from '../read-pages';

/** The statuses of a lesson still waiting on the user's decision. */
export const WAITING_LESSON_STATUSES = 'proposed,check_failed';

/**
 * The lessons API client (`/v1/lessons`). Provided by `Chats`, which holds the
 * daemon handle; a lessons card drawn without it has its buttons disabled.
 */
export const LessonsApiContext = createContext<DaemonApis['lessons'] | null>(
  null,
);

/** The knowledge API, for a lesson's target picker to list a project's documents; null leaves the picker without them. */
export const LessonsKnowledgeApiContext = createContext<
  DaemonApis['knowledge'] | null
>(null);

/**
 * The daemon's refusal as a lesson's error line, a near-duplicate one keeping
 * the handles it named so the row can vouch past them; the rest passes through.
 */
export function described(call: Promise<unknown>): Promise<void> {
  return call.then(
    () => undefined,
    (err: unknown) => {
      const similar = nearDuplicateHandles(err);
      throw similar !== null && similar.length > 0
        ? new NearDuplicateError(similar)
        : new Error(describeDaemonError(err));
    },
  );
}

/** Every active document in the requested project or team. */
export function documentsReaderOf(
  api: DaemonApis['knowledge'] | null,
): LessonDocumentsReader | null {
  if (api === null) {
    return null;
  }
  return (id: string, scope = 'project') =>
    readPagesTo(
      Infinity,
      (cursor: string | null) =>
        api.listKnowledge({
          place: [`${scope}:${id}`],
          status: 'active',
          limit: LIST_LIMIT,
          cursor: cursor ?? undefined,
        }),
      (page) => ({ rows: page.documents, next: page.next }),
    ).then(
      ({ rows }) =>
        rows.map((document) => ({
          handle: document.handle,
          title: document.title,
        })),
      (err: unknown) => {
        throw new Error(describeDaemonError(err));
      },
    );
}
