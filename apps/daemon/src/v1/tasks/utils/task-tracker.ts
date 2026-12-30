import { z } from 'zod';

import { parseJsonColumn } from '../../agents/utils/json-util';
import {
  ISSUE_TRACKERS,
  type IssueTrackerKind,
} from '../../mcp-registry/utils/issue-trackers';
import type { Task } from '../entity/task.entity';
import {
  type TaskTracker,
  TaskTrackerStatusSchema,
  type TaskWire,
} from '../tasks.types';

/** What a linked card remembers of its original besides its id, key and address. */
export const CardTrackerStateSchema = z.object({
  status: TaskTrackerStatusSchema.nullable(),
  /** When the reading BEGAN: a slower one begun earlier never overwrites it. */
  readAt: z.iso.datetime(),
  missing: z.boolean(),
  cut: z.boolean(),
  /** The connection it was read through; null project is the global list. */
  connection: z.object({ projectId: z.string().nullable(), name: z.string() }),
});
export type CardTrackerState = z.infer<typeof CardTrackerStateSchema>;

/** The original a new card is made from. */
export interface CardTracker {
  kind: IssueTrackerKind;
  issueId: string;
  key: string;
  url: string | null;
  state: CardTrackerState;
}

type TrackerColumns = Pick<
  Task,
  'trackerKind' | 'trackerIssueId' | 'trackerUrl' | 'trackerState' | 'sourceRef'
>;

/** The original of a linked card; null for any other card. */
export function trackerOf(task: TrackerColumns): CardTracker | null {
  if (task.trackerKind === null || task.trackerIssueId === null) {
    return null;
  }
  const state = CardTrackerStateSchema.safeParse(
    parseJsonColumn(task.trackerState),
  );
  return {
    kind: task.trackerKind,
    issueId: task.trackerIssueId,
    key: task.sourceRef ?? task.trackerIssueId,
    url: task.trackerUrl,
    state: state.success
      ? state.data
      : {
          status: null,
          readAt: new Date(0).toISOString(),
          missing: false,
          cut: false,
          connection: { projectId: null, name: '' },
        },
  };
}

export function trackerWireOf(task: TrackerColumns): TaskWire['tracker'] {
  const tracker = trackerOf(task);
  if (tracker === null) {
    return null;
  }
  const { status, readAt, missing, cut } = tracker.state;
  const wire: TaskTracker = {
    kind: tracker.kind,
    key: tracker.key,
    url: tracker.url,
    status,
    readAt,
    missing,
    cut,
  };
  return wire;
}

export function trackerTitle(kind: IssueTrackerKind): string {
  return ISSUE_TRACKERS[kind].title;
}

const KEY_IN_LINK =
  /(?:\/(?:issue|browse)\/|[?&]selectedIssue=)([A-Za-z][A-Za-z0-9_]*-\d+)(?:[/?#&]|$)/;

/** The issue a `sourceRef` names, whether it is a key in any case or a link to the issue. */
export function issueKeyOfRef(ref: string): string {
  const link = /^https?:\/\//i.test(ref) ? KEY_IN_LINK.exec(ref) : null;
  return (link?.[1] ?? ref).trim().toUpperCase();
}

/**
 * Whether a card stands for this issue: linked to it by the id that never
 * changes, or, unlinked, filed from its key or its link. A system analysis's
 * card never does, whatever its reference reads like.
 */
export function standsForIssue(
  card: Pick<Task, 'source' | 'sourceRef' | 'trackerKind' | 'trackerIssueId'>,
  issue: { kind: IssueTrackerKind; id: string; key: string },
): boolean {
  if (card.trackerKind !== null) {
    return card.trackerKind === issue.kind && card.trackerIssueId === issue.id;
  }
  return namesSameIssue(card, issue.key);
}

/** Whether a card's own reference names the issue `ref` does. */
export function namesSameIssue(
  card: Pick<Task, 'source' | 'sourceRef'>,
  ref: string,
): boolean {
  return (
    card.source === 'geniro' &&
    card.sourceRef !== null &&
    issueKeyOfRef(card.sourceRef) === issueKeyOfRef(ref)
  );
}
