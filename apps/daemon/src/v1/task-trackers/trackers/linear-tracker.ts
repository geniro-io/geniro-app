import { z } from 'zod';

import type { TrackerRead } from '../../mcp-registry/services/mcp-tracker-reads.service';
import {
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
  priorityOf,
  readAnswer,
  statusNameOf,
  titleOf,
} from './issue-text';
import {
  ISSUES_PER_PRESS,
  type IssueTracker,
  type TrackerIssue,
  type TrackerIssueReading,
  type TrackerIssueText,
} from './issue-tracker';

const HOST = 'linear.app';
/** `RetrieveEntities` takes no more at once. */
const ENTITIES_PER_CALL = 10;
const OPEN_STATUS_TYPES = ['triage', 'backlog', 'unstarted', 'started'];
const LISTED = {
  identifier: true,
  title: true,
  status: true,
  statusType: true,
  url: true,
  updatedAt: true,
};
const RETRIEVED = {
  ...LISTED,
  description: true,
  priority: true,
  dueDate: true,
  labels: true,
  trashed: true,
};

const optionalText = z.string().nullish().catch(null);
const IssueSchema = z.object({
  id: z.string().min(1),
  identifier: IssueKeySchema,
  title: z.string(),
  status: optionalText,
  statusType: optionalText,
  url: optionalText,
  updatedAt: optionalText,
});
const ListSchema = z.object({
  page: z.object({ hasMore: z.boolean() }).nullish(),
  issues: z.array(IssueSchema),
});
const EntitySchema = IssueSchema.extend({
  description: z.string().nullish(),
  priority: optionalText,
  dueDate: optionalText,
  labels: z
    .array(z.union([z.string(), z.object({ name: z.string() })]))
    .nullish()
    .catch(null),
});
const TrashedSchema = z.object({ id: z.string(), trashed: z.literal(true) });
const EntitiesSchema = z.object({
  entities: z.array(z.union([TrashedSchema, EntitySchema])),
});

const STATUS_KINDS: Readonly<Record<string, TaskTrackerStatus['kind']>> = {
  triage: 'open',
  backlog: 'open',
  unstarted: 'open',
  started: 'started',
  completed: 'done',
  canceled: 'canceled',
  duplicate: 'canceled',
};

const TYPES: Readonly<Record<string, TaskType>> = {
  bug: 'bug',
  feature: 'feature',
  improvement: 'improvement',
};

export const linearTracker: IssueTracker = {
  async list(read, query) {
    if (query !== null && (isIssueKey(query) || isIssueUrl(query))) {
      const [found] = (await retrieve(read, [query])).values();
      return {
        issues: found === undefined || found === 'missing' ? [] : [found],
        more: false,
        silentSites: [],
      };
    }
    const answer = await read({
      tool: 'ListIssues',
      args: {
        view: { type: 'All' },
        filter: {
          ...(query === null
            ? { assignee: { $is: 'current' } }
            : { title: { $contains: query } }),
          statusType: { $is: OPEN_STATUS_TYPES },
        },
        limit: ISSUES_PER_PRESS,
        orderBy: 'updatedAt',
        archiveMode: 'active',
        select: LISTED,
      },
      needs: ['view', 'filter', 'limit'],
    });
    const { issues, page } = readAnswer(ListSchema, answer);
    return {
      issues: issues.slice(0, ISSUES_PER_PRESS).map(issueOf),
      more:
        issues.length > ISSUES_PER_PRESS ||
        (page?.hasMore ?? issues.length === ISSUES_PER_PRESS),
      silentSites: [],
    };
  },

  async issues(read, ids) {
    const batches = Array.from(
      { length: Math.ceil(ids.length / ENTITIES_PER_CALL) },
      (_, n) => ids.slice(n * ENTITIES_PER_CALL, (n + 1) * ENTITIES_PER_CALL),
    );
    const readBatch = async (
      batch: readonly string[],
    ): Promise<[string, TrackerIssueReading][]> => {
      const found = await retrieve(read, batch).catch(trackerReadErrorOf);
      return batch.map((id) => [
        id,
        found instanceof Map ? (found.get(id) ?? 'missing') : found,
      ]);
    };
    return new Map((await Promise.all(batches.map(readBatch))).flat());
  },
};

function isIssueUrl(text: string): boolean {
  const key = issueKeyOfRef(text);
  return isIssueKey(key) && issueLink(text, HOST, key) !== null;
}

/** The named issues by their id; one the server left out is not there. */
async function retrieve(
  read: TrackerRead,
  ids: readonly string[],
): Promise<Map<string, TrackerIssueText | 'missing'>> {
  const answer = await read({
    tool: 'RetrieveEntities',
    args: {
      entities: ids.map((id) => ({ type: 'Issue', id })),
      selectByType: { Issue: RETRIEVED },
    },
    needs: ['entities', 'selectByType'],
  }).catch((error: unknown) => {
    if (
      ids.length === 1 &&
      error instanceof TrackerToolError &&
      error.missing
    ) {
      return { entities: [] };
    }
    throw error;
  });
  return new Map(
    readAnswer(EntitiesSchema, answer).entities.map(
      (entity): [string, TrackerIssueText | 'missing'] => {
        if ('trashed' in entity) {
          return [entity.id, 'missing'];
        }
        const issue = issueOf(entity);
        return [
          entity.id,
          {
            ...issue,
            ...descriptionOf(entity.description ?? '', 'Linear', issue.url),
            priority: priorityOf(entity.priority),
            dueDate: dayOf(entity.dueDate),
            type: typeOf(entity.labels ?? []),
          },
        ];
      },
    ),
  );
}

function issueOf(raw: z.infer<typeof IssueSchema>): TrackerIssue {
  return {
    id: raw.id,
    key: raw.identifier,
    url: issueLink(raw.url, HOST, raw.identifier),
    title: titleOf(raw.title),
    status: raw.status
      ? {
          name: statusNameOf(raw.status),
          kind: STATUS_KINDS[raw.statusType ?? ''] ?? 'unknown',
        }
      : null,
    updatedAt: instantOf(raw.updatedAt),
    site: null,
  };
}

function typeOf(labels: readonly (string | { name: string })[]): TaskType {
  for (const label of labels) {
    const type =
      TYPES[(typeof label === 'string' ? label : label.name).toLowerCase()];
    if (type !== undefined) {
      return type;
    }
  }
  return 'task';
}
