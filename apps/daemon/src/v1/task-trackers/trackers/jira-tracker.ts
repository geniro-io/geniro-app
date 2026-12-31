import { z } from 'zod';

import type { TrackerRead } from '../../mcp-registry/services/mcp-tracker-reads.service';
import {
  TrackerReadError,
  trackerReadErrorOf,
  TrackerToolError,
} from '../../mcp-registry/utils/tracker-read-error';
import type { TaskTrackerStatus, TaskType } from '../../tasks/tasks.types';
import { issueKeyOfRef } from '../../tasks/utils/task-tracker';
import {
  dayOf,
  descriptionOf,
  instantOf,
  isIssueKey,
  IssueKeySchema,
  issueLink,
  labelsOf,
  LISTED_TEXT_MAX,
  nameOf,
  priorityOf,
  readAnswer,
  textOfAdf,
  textOfHtml,
  titleOf,
} from './issue-text';
import {
  ISSUES_PER_PRESS,
  type IssueTracker,
  type TrackerIssue,
  type TrackerIssueReading,
  type TrackerStage,
} from './issue-tracker';

/** How many sites of one sign-in a list is read from. */
const SITES_MAX = 5;
/** The server gives at most this many issues a page, whatever it is asked for (atlassian-mcp-server #221, #225). */
const REAL_PAGE = 5;
const PAGES_MAX = 10;
const FIELDS = [
  'summary',
  'status',
  'updated',
  'description',
  'priority',
  'issuetype',
  'duedate',
  'labels',
  'project',
  'assignee',
];

interface Site {
  id: string;
  url: string;
  host: string;
  name: string;
  /** What tells its issues from another site's; null when it is the only one. */
  label: string | null;
}

const idOf = z.union([z.string().min(1), z.number().transform(String)]);
const optionalText = z.string().nullish().catch(undefined);
const optionalName = z.object({ name: z.string() }).nullish().catch(undefined);

const SiteSchema = z.object({
  id: z.string().min(1),
  url: z.url(),
  name: z.string(),
});
const IssueSchema = z.object({
  id: idOf,
  key: IssueKeySchema,
  fields: z.object({
    summary: z.string(),
    status: z
      .object({
        name: z.string(),
        statusCategory: z.object({ key: z.string() }).nullish().catch(null),
      })
      .nullish()
      .catch(null),
    updated: optionalText,
    description: z.unknown().optional(),
    priority: optionalName,
    issuetype: optionalName,
    duedate: optionalText,
    labels: z.array(z.string()).nullish().catch(undefined),
    project: optionalName,
    assignee: z.object({ displayName: z.string() }).nullish().catch(undefined),
  }),
});
type RawIssue = z.infer<typeof IssueSchema>;
const PageSchema = z.object({
  issues: z.object({
    nodes: z.array(IssueSchema),
    remainingCount: z.number().nullish(),
    pageInfo: z
      .object({
        hasNextPage: z.boolean().nullish(),
        endCursor: z.string().nullish(),
      })
      .nullish(),
  }),
});

const STATUS_KINDS: Readonly<Record<string, TaskTrackerStatus['kind']>> = {
  new: 'open',
  indeterminate: 'started',
  done: 'done',
};

const STAGES: Readonly<Record<string, TrackerStage>> = {
  new: 'todo',
  indeterminate: 'started',
};

const TYPES: Readonly<Record<string, TaskType>> = {
  bug: 'bug',
  feature: 'feature',
  story: 'feature',
  'new feature': 'feature',
  improvement: 'improvement',
};

export const jiraTracker = {
  async list(read, query) {
    const all = await sitesOf(read);
    const named = query === null ? null : issueKeyOfRef(query);
    if (query !== null && named !== null && isIssueKey(named)) {
      return namedIssue(read, all, query, named);
    }
    const jql = searchOf(query);
    if (jql === null) {
      return { issues: [], more: false, silentSites: [], textFailures: [] };
    }
    const sites = all.slice(0, SITES_MAX);
    const share = Math.floor(ISSUES_PER_PRESS / sites.length);
    const lists = await answersOf(sites, (site) =>
      search(read, site, jql, share),
    );
    return {
      issues: lists.answers
        .flatMap(({ issues }) => issues)
        .sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? '')),
      more:
        all.length > sites.length ||
        lists.silentSites.length > 0 ||
        lists.answers.some(({ more }) => more),
      silentSites: lists.silentSites,
      textFailures: [],
    };
  },

  async issues(read, ids) {
    let sites: Site[];
    try {
      sites = await sitesOf(read);
    } catch (error) {
      const failure = trackerReadErrorOf(error);
      return new Map(ids.map((id) => [id, failure]));
    }
    const readIssue = async (
      id: string,
    ): Promise<[string, TrackerIssueReading]> => {
      const [cloudId, issueId] = partsOf(id);
      const site = sites.find((held) => held.id === cloudId);
      return [
        id,
        site === undefined
          ? 'missing'
          : await retrieve(read, site, issueId, { expected: id }).catch(
              trackerReadErrorOf,
            ),
      ];
    };
    return new Map(await Promise.all(ids.map(readIssue)));
  },
} satisfies IssueTracker;

/** The issue a key or a link names: on the link's own site, or on every site that has the key. */
async function namedIssue(
  read: TrackerRead,
  all: readonly Site[],
  query: string,
  key: string,
): ReturnType<IssueTracker['list']> {
  const host = URL.parse(query)?.host ?? null;
  const sites = all
    .filter((site) => host === null || site.host === host)
    .slice(0, SITES_MAX);
  const { answers, silentSites } = await answersOf(sites, (site) =>
    retrieve(read, site, key, { textMax: LISTED_TEXT_MAX }),
  );
  return {
    issues: answers.filter((answer) => answer !== 'missing'),
    more: silentSites.length > 0,
    silentSites,
    textFailures: [],
  };
}

/** What each site answered, and the names of those that did not; it fails only when none did. */
async function answersOf<T>(
  sites: readonly Site[],
  ask: (site: Site) => Promise<T>,
): Promise<{ answers: T[]; silentSites: string[] }> {
  const settled = await Promise.allSettled(sites.map(ask));
  const answers = settled.flatMap((result) =>
    result.status === 'fulfilled' ? [result.value] : [],
  );
  const failed = settled.find((result) => result.status === 'rejected');
  if (answers.length === 0 && failed !== undefined) {
    throw failed.reason;
  }
  return {
    answers,
    silentSites: sites
      .filter((_, n) => settled[n]?.status === 'rejected')
      .map((site) => nameOf(site.name)),
  };
}

/** The Jira sites this sign-in sees. One may be listed twice (#283). */
async function sitesOf(read: TrackerRead): Promise<Site[]> {
  const answer = await read({
    tool: 'getAccessibleAtlassianResources',
    args: {},
    needs: [],
  });
  const listed = Array.isArray(answer)
    ? answer
    : Object.values(answer ?? {}).find(Array.isArray);
  const sites = [
    ...new Map(
      readAnswer(z.array(SiteSchema), listed).map((site) => [site.id, site]),
    ).values(),
  ];
  if (sites.length === 0) {
    throw new TrackerReadError('TRACKER_NO_SITE');
  }
  return sites.map((site) => ({
    ...site,
    host: new URL(site.url).host,
    label: sites.length > 1 ? nameOf(site.name) : null,
  }));
}

/**
 * The words of a search as JQL, null when it holds none. Only letters and
 * digits go in, in lower case, so nothing a person types becomes a condition.
 */
function searchOf(query: string | null): string | null {
  if (query === null) {
    return 'assignee = currentUser() AND statusCategory != Done ORDER BY updated DESC';
  }
  const words = query
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
  return words === ''
    ? null
    : `statusCategory != Done AND summary ~ "${words}" ORDER BY updated DESC`;
}

/**
 * Up to `limit` issues of one site. A page shorter than asked that still has
 * more behind it cannot be followed by its own cursor, which skips what it
 * left out (#221), so the list starts again in pages of the size the server
 * really gives. A rest shorter than such a page is left out and told as `more`:
 * the server may hand over a whole page whatever it is asked for.
 */
async function search(
  read: TrackerRead,
  site: Site,
  jql: string,
  limit: number,
): Promise<{ issues: TrackerIssue[]; more: boolean }> {
  const page = async (maxResults: number, nextPageToken?: string) => {
    const answer = await read({
      tool: 'searchJiraIssuesUsingJql',
      args: {
        cloudId: site.id,
        jql,
        maxResults,
        fields: FIELDS,
        responseContentFormat: 'markdown',
        ...(nextPageToken === undefined ? {} : { nextPageToken }),
      },
      needs: ['cloudId', 'jql', 'maxResults'],
    });
    const { issues } = readAnswer(PageSchema, answer);
    const format = recordOf(answer).appliedContentFormat;
    return {
      nodes: issues.nodes.map((node) =>
        issueOf(site, node, format, LISTED_TEXT_MAX),
      ),
      cursor: issues.pageInfo?.endCursor ?? null,
      more:
        (issues.remainingCount ?? 0) > 0 ||
        issues.pageInfo?.hasNextPage === true,
    };
  };
  const found = new Map<string, TrackerIssue>();
  const keep = (nodes: readonly TrackerIssue[]): number => {
    const before = found.size;
    for (const node of nodes) {
      found.set(node.id, found.get(node.id) ?? node);
    }
    return found.size - before;
  };
  let last = await page(limit);
  keep(last.nodes);
  if (last.more && last.nodes.length < limit) {
    let cursor: string | undefined;
    const seen = new Set<string>();
    for (let n = 0; n < PAGES_MAX && found.size + REAL_PAGE <= limit; n += 1) {
      last = await page(REAL_PAGE, cursor);
      keep(last.nodes);
      if (!last.more || last.cursor === null || seen.has(last.cursor)) {
        break;
      }
      seen.add(last.cursor);
      cursor = last.cursor;
    }
  }
  const issues = [...found.values()];
  return {
    issues: issues.slice(0, limit),
    more: last.more || issues.length > limit,
  };
}

async function retrieve(
  read: TrackerRead,
  site: Site,
  issueIdOrKey: string,
  { expected, textMax }: { expected?: string; textMax?: number },
): Promise<TrackerIssue | 'missing'> {
  let answer: unknown;
  try {
    answer = await read({
      tool: 'getJiraIssue',
      args: {
        cloudId: site.id,
        issueIdOrKey,
        fields: FIELDS,
        responseContentFormat: 'markdown',
      },
      needs: ['cloudId', 'issueIdOrKey'],
    });
  } catch (error) {
    if (error instanceof TrackerToolError && error.missing) {
      return 'missing';
    }
    throw error;
  }
  const { issue, format } = unwrapped(answer);
  const found = issueOf(site, readAnswer(IssueSchema, issue), format, textMax);
  if (expected !== undefined && found.id !== expected) {
    throw new TrackerReadError('TRACKER_TOOLS_CHANGED');
  }
  return found;
}

/** One issue comes in `data` (#275), as the only one of `issues.nodes` (#213), or as it is. */
function unwrapped(answer: unknown): { issue: unknown; format: unknown } {
  const root = recordOf(answer);
  const inner = 'data' in root ? recordOf(root.data) : root;
  const nodes = recordOf(inner.issues).nodes;
  return {
    issue: Array.isArray(nodes) ? nodes[0] : inner,
    format: inner.appliedContentFormat,
  };
}

function textOf(
  raw: unknown,
  format: unknown,
  url: string | null,
  max: number | undefined,
): Pick<TrackerIssue, 'description' | 'cut'> {
  if (raw === undefined) {
    // The server drops fields without a word (#256, #333).
    return { description: undefined, cut: false };
  }
  if (raw === null) {
    return { description: null, cut: false };
  }
  if (typeof raw === 'string' && format !== 'html') {
    return descriptionOf(raw, 'Jira', url, max);
  }
  const text = typeof raw === 'string' ? textOfHtml(raw) : textOfAdf(raw);
  return { ...descriptionOf(text, 'Jira', url, max), cut: true };
}

function issueOf(
  site: Site,
  { id, key, fields }: RawIssue,
  format: unknown,
  textMax: number | undefined,
): TrackerIssue {
  const url = issueLink(`https://${site.host}/browse/${key}`, site.host, key);
  const { priority, issuetype, duedate, labels, project, assignee } = fields;
  return {
    id: `${site.id}:${id}`,
    key,
    url,
    title: titleOf(fields.summary),
    status: fields.status
      ? {
          name: nameOf(fields.status.name),
          kind:
            STATUS_KINDS[fields.status.statusCategory?.key ?? ''] ?? 'unknown',
        }
      : null,
    stage: STAGES[fields.status?.statusCategory?.key ?? ''] ?? null,
    updatedAt: instantOf(fields.updated),
    site: site.label,
    ...textOf(fields.description, format, url, textMax),
    priority: priority === undefined ? undefined : priorityOf(priority?.name),
    dueDate: duedate === undefined ? undefined : dayOf(duedate),
    type:
      issuetype === undefined
        ? undefined
        : (TYPES[issuetype?.name.toLowerCase() ?? ''] ?? 'task'),
    labels: labels === undefined ? undefined : labelsOf(labels ?? []),
    project: project ? nameOf(project.name) : project,
    assignee: assignee ? nameOf(assignee.displayName) : assignee,
  };
}

function partsOf(id: string): [cloudId: string, issueId: string] {
  const at = id.indexOf(':');
  return [id.slice(0, at), id.slice(at + 1)];
}

function recordOf(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null
    ? (value as Record<string, unknown>)
    : {};
}
