import { z } from 'zod';

import type { LoopbackMcpAnswer } from '../../mcp-registry/__tests__/loopback-mcp-server';

/** An invented issue of an invented site; a test changes it between its steps. */
export interface FakeJiraIssue {
  id: string;
  key: string;
  fields: Record<string, unknown> & { summary: string };
  gone?: boolean;
}

export function jiraIssue(
  key: string,
  fields: Record<string, unknown> = {},
): FakeJiraIssue {
  const n = Number(key.split('-')[1]);
  return {
    id: String(10_000 + n),
    key,
    fields: {
      summary: `Issue ${key}`,
      description: `Text of ${key}`,
      status: { name: 'To Do', statusCategory: { key: 'new' } },
      priority: { name: 'High' },
      issuetype: { name: 'Bug' },
      duedate: null,
      labels: [],
      project: { name: 'Shop' },
      assignee: { displayName: 'Sam Doe' },
      updated: `2026-12-01T10:00:${String(n % 60).padStart(2, '0')}.000+0000`,
      ...fields,
    },
  };
}

export interface FakeJiraSite {
  id: string;
  name: string;
  issues: FakeJiraIssue[];
  /** Why the site refuses every request about it. */
  refuses?: string;
}

export interface FakeJiraManners {
  /** The most issues a page holds, whatever is asked for; it then says there is no next page. */
  page?: number;
  /** The cursor of a page asked to be larger skips what the page left out. */
  cursorSkips?: boolean;
  /** Fields left out of every answer without a word. */
  drops?: readonly string[];
  wraps?: 'data' | 'nodes' | 'plain';
  format?: 'markdown' | 'html';
}

/** The three reading tools of Atlassian's MCP server over `sites`, as its users reported they answer. */
export function fakeJira(
  sites: FakeJiraSite[],
  manners: FakeJiraManners = {},
): Record<string, LoopbackMcpAnswer> {
  const siteOf = (cloudId: unknown): FakeJiraSite => {
    const site = sites.find((held) => held.id === cloudId);
    if (site === undefined || site.refuses !== undefined) {
      throw new Error(site?.refuses ?? 'no such site');
    }
    return site;
  };
  const shown = (issue: FakeJiraIssue, fields: unknown) => ({
    id: issue.id,
    key: issue.key,
    fields: Object.fromEntries(
      Object.entries(issue.fields).filter(
        ([name]) =>
          (fields as string[]).includes(name) &&
          manners.drops?.includes(name) !== true,
      ),
    ),
  });
  return {
    getAccessibleAtlassianResources: {
      input: z.strictObject({}),
      answer: () =>
        sites.map(({ id, name }) => ({
          id,
          name,
          url: `https://${name}.atlassian.net`,
          scopes: ['read:jira:agent-interface'],
        })),
    },
    searchJiraIssuesUsingJql: {
      input: z.strictObject({
        cloudId: z.string(),
        jql: z.string(),
        maxResults: z.number().int().max(50).optional(),
        fields: z.array(z.string()).optional(),
        responseContentFormat: z.enum(['markdown', 'adf']).optional(),
        nextPageToken: z.string().optional(),
      }),
      answer: ({ cloudId, jql, maxResults, fields, nextPageToken }) => {
        const words = /summary ~ "([^"]*)"/.exec(String(jql))?.[1];
        const matched = siteOf(cloudId)
          .issues.filter((issue) => issue.gone !== true)
          .filter((issue) =>
            issue.fields.summary.toLowerCase().includes(words ?? ''),
          )
          .sort((a, b) =>
            String(b.fields.updated).localeCompare(String(a.fields.updated)),
          );
        const from = Number(nextPageToken ?? 0);
        const asked = Number(maxResults ?? 50);
        const nodes = matched.slice(
          from,
          from + Math.min(asked, manners.page ?? asked),
        );
        const next =
          from + (manners.cursorSkips === true ? asked : nodes.length);
        const remaining = matched.length - from - nodes.length;
        return {
          issues: {
            nodes: nodes.map((issue) => shown(issue, fields)),
            totalCount: matched.length,
            remainingCount: remaining,
            pageInfo: {
              hasNextPage: manners.page === undefined && remaining > 0,
              endCursor: remaining > 0 ? String(next) : null,
            },
          },
        };
      },
    },
    getJiraIssue: {
      input: z.strictObject({
        cloudId: z.string(),
        issueIdOrKey: z.string(),
        fields: z.array(z.string()).optional(),
        responseContentFormat: z.enum(['markdown', 'adf']).optional(),
      }),
      answer: ({ cloudId, issueIdOrKey, fields }) => {
        const issue = siteOf(cloudId).issues.find(
          (held) => held.id === issueIdOrKey || held.key === issueIdOrKey,
        );
        if (issue === undefined || issue.gone === true) {
          throw new Error(
            'Issue does not exist or you do not have permission to see it.',
          );
        }
        const one = shown(issue, fields);
        const format = {
          appliedContentFormat: manners.format ?? 'markdown',
        };
        return manners.wraps === 'nodes'
          ? { issues: { nodes: [one] }, ...format }
          : manners.wraps === 'plain'
            ? { ...one, ...format }
            : { data: { ...format, ...one } };
      },
    },
  };
}
