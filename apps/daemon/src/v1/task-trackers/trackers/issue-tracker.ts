import type { TrackerRead } from '../../mcp-registry/services/mcp-tracker-reads.service';
import type { TrackerReadError } from '../../mcp-registry/utils/tracker-read-error';
import type {
  TaskPriority,
  TaskTrackerStatus,
  TaskType,
} from '../../tasks/tasks.types';

export const ISSUES_PER_PRESS = 50;

/** Where an issue stands in its tracker's own flow, in the order a person takes from it. */
export const TRACKER_STAGES = ['started', 'todo', 'backlog', 'triage'] as const;
export type TrackerStage = (typeof TRACKER_STAGES)[number];

/** An optional field is undefined when the tracker did not send it, which is no sign that it is empty. */
export interface TrackerIssue {
  id: string;
  key: string;
  url: string | null;
  title: string;
  status: TaskTrackerStatus | null;
  /** Null for a closed issue and for a status the tracker did not explain. */
  stage: TrackerStage | null;
  updatedAt: string | null;
  /** Jira: the site it is on, when this sign-in sees several. */
  site: string | null;
  description?: string | null;
  /** The description was shortened or lost its markup. */
  cut: boolean;
  priority?: TaskPriority;
  dueDate?: string | null;
  type?: TaskType;
  /** Without the one its type was read from. */
  labels?: string[];
  project?: string | null;
  assignee?: string | null;
}

export interface TrackerIssueList {
  issues: TrackerIssue[];
  more: boolean;
  /** Jira: the sites that did not answer. */
  silentSites: string[];
  /** Why the texts of some issues are not here; the issues themselves are. */
  textFailures: TrackerReadError[];
}

export type TrackerIssueReading = TrackerIssue | 'missing' | TrackerReadError;

/** How one tracker's MCP server is asked, and how its answers read. */
export interface IssueTracker {
  /** The open issues assigned to whoever signed in, the last updated first; with `query` the open ones of anyone, or the one issue a key or a link names. Each comes with what a person reads before taking it, its text shortened; a tracker whose list carries no texts reads them by `readTexts`, which waits less. */
  list(
    read: TrackerRead,
    query: string | null,
    readTexts: () => TrackerRead,
  ): Promise<TrackerIssueList>;
  issues(
    read: TrackerRead,
    ids: readonly string[],
  ): Promise<Map<string, TrackerIssueReading>>;
}
