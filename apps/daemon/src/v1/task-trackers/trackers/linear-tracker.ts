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
  titleOf,
} from './issue-text';
import {
  ISSUES_PER_PRESS,
  type IssueTracker,
  type TrackerIssue,
  type TrackerIssueReading,
  type TrackerStage,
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
/** An unknown field may fail the whole answer, so `project` and `assignee` wait for a proof that Linear's server knows them. */
const RETRIEVED = {
  ...LISTED,
  description: true,
  priority: true,
  dueDate: true,
  labels: true,
  trashed: true,
};

const optionalText = z.string().nullish().catch(undefined);
const IssueSchema = z.object({
  id: z.string().min(1),
  identifier: IssueKeySchema,
  title: z.string(),
  status: optionalText,
  statusType: optionalText,
  url: optionalText,
  updatedAt: optionalText,
});
type RawIssue = z.infer<typeof IssueSchema>;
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
    .catch(undefined),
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

const STAGES: Readonly<Record<string, TrackerStage>> = {
  started: 'started',
  unstarted: 'todo',
  backlog: 'backlog',
  triage: 'triage',
};

const TYPES: Readonly<Record<string, TaskType>> = {
  bug: 'bug',
  feature: 'feature',
  improvement: 'improvement',
};

export const linearTracker: IssueTracker = {
  async list(read, query, readTexts) {
    if (query !== null && (isIssueKey(query) || isIssueUrl(query))) {
      const [found] = (
        await retrieve(read, [query], { textMax: LISTED_TEXT_MAX })
      ).values();
      return {
        issues: found === undefined || found === 'missing' ? [] : [found],
        more: false,
        silentSites: [],
        textFailures: [],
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
    const listed = new Map(
      issues.slice(0, ISSUES_PER_PRESS).map((issue) => [issue.id, issue]),
    );
    const whole = await readIssues(readTexts(), [...listed.keys()], {
      textMax: LISTED_TEXT_MAX,
      listed,
    });
    return {
      issues: [...listed.values()].map((issue) => {
        const found = whole.get(issue.id);
        return found === undefined ||
          found === 'missing' ||
          found instanceof TrackerReadError
          ? issueOf(issue)
          : found;
      }),
      more:
        issues.length > ISSUES_PER_PRESS ||
        (page?.hasMore ?? issues.length === ISSUES_PER_PRESS),
      silentSites: [],
      textFailures: [...whole.values()].filter(
        (found) => found instanceof TrackerReadError,
      ),
    };
  },

  issues: (read, ids) => readIssues(read, ids),
};

interface RetrieveOptions {
  textMax?: number;
  /** What the list said of these issues, kept where this answer leaves a field out. */
  listed?: ReadonlyMap<string, RawIssue>;
}

async function readIssues(
  read: TrackerRead,
  ids: readonly string[],
  options?: RetrieveOptions,
): Promise<Map<string, TrackerIssueReading>> {
  const batches = Array.from(
    { length: Math.ceil(ids.length / ENTITIES_PER_CALL) },
    (_, n) => ids.slice(n * ENTITIES_PER_CALL, (n + 1) * ENTITIES_PER_CALL),
  );
  const readBatch = async (
    batch: readonly string[],
  ): Promise<[string, TrackerIssueReading][]> => {
    const found = await retrieve(read, batch, options).catch(
      trackerReadErrorOf,
    );
    return batch.map((id) => [
      id,
      found instanceof Map ? (found.get(id) ?? 'missing') : found,
    ]);
  };
  return new Map((await Promise.all(batches.map(readBatch))).flat());
}

function isIssueUrl(text: string): boolean {
  const key = issueKeyOfRef(text);
  return isIssueKey(key) && issueLink(text, HOST, key) !== null;
}

/** The named issues by their id; one the server left out is not there. */
async function retrieve(
  read: TrackerRead,
  ids: readonly string[],
  { textMax, listed }: RetrieveOptions = {},
): Promise<Map<string, TrackerIssue | 'missing'>> {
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
      (entity): [string, TrackerIssue | 'missing'] => {
        if ('trashed' in entity) {
          return [entity.id, 'missing'];
        }
        const issue = issueOf({ ...listed?.get(entity.id), ...sentOf(entity) });
        return [
          entity.id,
          {
            ...issue,
            ...(entity.description === undefined
              ? {}
              : descriptionOf(
                  entity.description ?? '',
                  'Linear',
                  issue.url,
                  textMax,
                )),
            ...typeAndLabels(entity.labels),
            priority:
              entity.priority === undefined
                ? undefined
                : priorityOf(entity.priority),
            dueDate:
              entity.dueDate === undefined ? undefined : dayOf(entity.dueDate),
          },
        ];
      },
    ),
  );
}

/** Only the fields the server sent, a null one included. */
function sentOf<T extends object>(entity: T): T {
  return Object.fromEntries(
    Object.entries(entity).filter(([, value]) => value !== undefined),
  ) as T;
}

function issueOf(raw: RawIssue): TrackerIssue {
  return {
    id: raw.id,
    key: raw.identifier,
    url: issueLink(raw.url, HOST, raw.identifier),
    title: titleOf(raw.title),
    status: raw.status
      ? {
          name: nameOf(raw.status),
          kind: STATUS_KINDS[raw.statusType ?? ''] ?? 'unknown',
        }
      : null,
    stage: STAGES[raw.statusType ?? ''] ?? null,
    updatedAt: instantOf(raw.updatedAt),
    site: null,
    cut: false,
  };
}

/** Linear has no type of its own: the first label that names one is it. */
function typeAndLabels(
  raw: readonly (string | { name: string })[] | null | undefined,
): Pick<TrackerIssue, 'type' | 'labels'> {
  if (raw === undefined) {
    return {};
  }
  const names = (raw ?? []).map((label) =>
    typeof label === 'string' ? label : label.name,
  );
  const typed = names.find((name) => TYPES[name.toLowerCase()] !== undefined);
  return {
    type: typed === undefined ? 'task' : TYPES[typed.toLowerCase()],
    labels: labelsOf(names.filter((name) => name !== typed)),
  };
}
