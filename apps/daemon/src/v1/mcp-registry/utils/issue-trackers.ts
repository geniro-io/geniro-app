import { z } from 'zod';

import { environment } from '../../../environments';
import type { McpServerFile } from '../mcp-registry.types';

export const ISSUE_TRACKER_KINDS = ['linear', 'jira'] as const;
export const IssueTrackerKindSchema = z
  .enum(ISSUE_TRACKER_KINDS)
  .meta({ id: 'IssueTrackerKind' });
export type IssueTrackerKind = z.infer<typeof IssueTrackerKindSchema>;

export interface IssueTrackerFacts {
  title: string;
  /** What Connect adds. */
  url: string;
  /** A connection to this host is this tracker, whatever its path. */
  host: string;
  /** What Connect asks for; writing is for the agent, never the daemon. */
  scopes: readonly string[];
  /** The only tools the daemon itself may call. */
  readTools: readonly string[];
}

export const ISSUE_TRACKERS: Readonly<
  Record<IssueTrackerKind, IssueTrackerFacts>
> = {
  linear: {
    title: 'Linear',
    url: 'https://mcp.linear.app/mcp',
    host: 'mcp.linear.app',
    scopes: ['read', 'write'],
    readTools: ['ListIssues', 'RetrieveEntities'],
  },
  jira: {
    title: 'Jira',
    url: 'https://mcp.atlassian.com/v2/mcp',
    host: 'mcp.atlassian.com',
    scopes: [
      'read:me',
      'read:account',
      'offline_access',
      'read:jira:agent-interface',
      'write:jira:agent-interface',
      'search:jira:agent-interface',
    ],
    readTools: [
      'getAccessibleAtlassianResources',
      'searchJiraIssuesUsingJql',
      'getJiraIssue',
    ],
  },
};

const StandTrackersSchema = z.partialRecord(IssueTrackerKindSchema, z.url());

/** The addresses a stand serves its fake trackers at; none outside a stand. */
export function standTrackers(): Partial<Record<IssueTrackerKind, string>> {
  const { standMode, standTrackers: given } = environment;
  return standMode && given !== null
    ? StandTrackersSchema.parse(JSON.parse(given))
    : {};
}

/** The address Connect adds for a tracker. */
export function trackerUrl(kind: IssueTrackerKind): string {
  return standTrackers()[kind] ?? ISSUE_TRACKERS[kind].url;
}

/** Which tracker a connection leads to, or null for any other server. */
export function trackerKindOf(
  server: Pick<McpServerFile, 'kind' | 'url'> | null,
): IssueTrackerKind | null {
  if (server?.kind !== 'remote' || server.url === undefined) {
    return null;
  }
  const { url } = server;
  const stand = standTrackers();
  return (
    ISSUE_TRACKER_KINDS.find((kind) =>
      stand[kind] === undefined
        ? isAt(url, ISSUE_TRACKERS[kind].host)
        : url === stand[kind],
    ) ?? null
  );
}

function isAt(url: string, host: string): boolean {
  const parsed = URL.parse(url);
  return parsed?.protocol === 'https:' && parsed.host === host;
}
