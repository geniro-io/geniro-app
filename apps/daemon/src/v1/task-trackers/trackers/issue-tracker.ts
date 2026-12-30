import type { TrackerRead } from '../../mcp-registry/services/mcp-tracker-reads.service';
import type { TrackerReadError } from '../../mcp-registry/utils/tracker-read-error';
import type {
  TaskPriority,
  TaskTrackerStatus,
  TaskType,
} from '../../tasks/tasks.types';

export const ISSUES_PER_PRESS = 50;

export interface TrackerIssue {
  id: string;
  key: string;
  url: string | null;
  title: string;
  status: TaskTrackerStatus | null;
  updatedAt: string | null;
  /** Jira: the site it is on, when this sign-in sees several. */
  site: string | null;
}

export interface TrackerIssueText extends TrackerIssue {
  /** Undefined when the tracker did not say, which is no sign that it is empty. */
  description: string | null | undefined;
  /** The description was shortened or lost its markup. */
  cut: boolean;
  priority: TaskPriority;
  dueDate: string | null;
  type: TaskType;
}

export interface TrackerIssueList {
  issues: TrackerIssue[];
  more: boolean;
  /** Jira: the sites that did not answer. */
  silentSites: string[];
}

export type TrackerIssueReading =
  TrackerIssueText | 'missing' | TrackerReadError;

/** How one tracker's MCP server is asked, and how its answers read. */
export interface IssueTracker {
  /** The open issues assigned to whoever signed in, the last updated first; with `query` the open ones of anyone, or the one issue a key or a link names. */
  list(read: TrackerRead, query: string | null): Promise<TrackerIssueList>;
  issues(
    read: TrackerRead,
    ids: readonly string[],
  ): Promise<Map<string, TrackerIssueReading>>;
}
