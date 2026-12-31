import { z } from 'zod';

import type { LoopbackMcpAnswer } from '../../mcp-registry/__tests__/loopback-mcp-server';

/** An invented issue of an invented workspace; a test changes it between its steps. */
export interface FakeLinearIssue {
  id: string;
  identifier: string;
  title: string;
  description: string | null;
  status: string;
  statusType: string;
  priority: string;
  dueDate: string | null;
  labels: string[];
  updatedAt: string;
  mine: boolean;
  trashed?: boolean;
}

export function linearIssue(
  key: string,
  over: Partial<FakeLinearIssue> = {},
): FakeLinearIssue {
  const n = key.split('-')[1] ?? '0';
  return {
    id: `00000000-0000-4000-8000-${n.padStart(12, '0')}`,
    identifier: key,
    title: `Issue ${key}`,
    description: `Text of ${key}`,
    status: 'Todo',
    statusType: 'unstarted',
    priority: 'Medium',
    dueDate: null,
    labels: [],
    updatedAt: '2026-12-01T10:00:00.000Z',
    mine: true,
    ...over,
  };
}

const urlOf = (issue: FakeLinearIssue): string =>
  `https://linear.app/acme/issue/${issue.identifier}/slug`;

/** The fields its server is known to have; it refuses a request that names any other. */
const KNOWN_FIELDS: ReadonlySet<string> = new Set([
  'identifier',
  'title',
  'status',
  'statusType',
  'url',
  'updatedAt',
  'description',
  'priority',
  'dueDate',
  'labels',
  'trashed',
]);

function selectedOf(select: unknown): string[] {
  const names = Object.keys(select as Record<string, true>);
  const unknown = names.find((name) => !KNOWN_FIELDS.has(name));
  if (unknown !== undefined) {
    throw new Error(`Unknown field "${unknown}" on Issue`);
  }
  return names;
}

/** The two reading tools of Linear's MCP server over `issues`, held to the arguments the real ones take. */
export function fakeLinear(
  issues: FakeLinearIssue[],
): Record<string, LoopbackMcpAnswer> {
  const live = () => issues.filter((issue) => issue.trashed !== true);
  return {
    ListIssues: {
      input: z.strictObject({
        view: z.object({ type: z.literal('All') }),
        filter: z.record(z.string(), z.unknown()).optional(),
        limit: z.number().int().min(1).max(50).optional(),
        skip: z.number().optional(),
        archiveMode: z.enum(['active', 'all']).optional(),
        orderBy: z.enum(['manual', 'updatedAt']).optional(),
        select: z.record(z.string(), z.unknown()).optional(),
      }),
      answer: ({ filter, limit, select }) => {
        selectedOf(select);
        const asked = filter as {
          assignee?: unknown;
          title?: { $contains: string };
          statusType: { $is: string[] };
        };
        const matched = live()
          .filter((issue) => asked.statusType.$is.includes(issue.statusType))
          .filter((issue) => asked.assignee === undefined || issue.mine)
          .filter((issue) =>
            issue.title
              .toLowerCase()
              .includes(asked.title?.$contains.toLowerCase() ?? ''),
          )
          .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
        const shown = matched.slice(0, Number(limit ?? 25));
        return {
          page: {
            offset: 0,
            count: shown.length,
            hasMore: matched.length > shown.length,
          },
          issues: shown.map((issue) => ({
            id: issue.id,
            identifier: issue.identifier,
            title: issue.title,
            status: issue.status,
            statusType: issue.statusType,
            url: urlOf(issue),
            updatedAt: issue.updatedAt,
          })),
        };
      },
    },
    RetrieveEntities: {
      input: z.strictObject({
        entities: z
          .array(z.object({ type: z.literal('Issue'), id: z.string() }))
          .max(10),
        selectByType: z.record(z.string(), z.unknown()).optional(),
      }),
      answer: ({ entities, selectByType }) => {
        const selected = selectedOf((selectByType as { Issue: unknown }).Issue);
        return {
          entities: (entities as { id: string }[]).flatMap(({ id }) =>
            issues
              .filter(
                (issue) =>
                  issue.id === id ||
                  issue.identifier === id.toUpperCase() ||
                  urlOf(issue) === id,
              )
              .map((issue) => ({
                entityName: 'Issue',
                id: issue.id,
                ...Object.fromEntries(
                  Object.entries({ ...issue, url: urlOf(issue) }).filter(
                    ([field]) => selected.includes(field),
                  ),
                ),
              })),
          ),
        };
      },
    },
  };
}
