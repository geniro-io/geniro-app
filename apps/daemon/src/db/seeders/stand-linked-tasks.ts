import type { EntityManager } from '@mikro-orm/sqlite';

import { Task } from '../../v1/tasks/entity/task.entity';
import type { CardTrackerState } from '../../v1/tasks/utils/task-tracker';
import {
  type BoardCard,
  boardCardId,
  standProjectFolder,
  writeBoardCard,
  writeBoardProject,
} from './stand-seed-helpers';

const MINUTE = 60_000;

/** The id `scripts/stand/fake-tracker.mjs` gives this issue; twin of its `linearIdOf`. */
function linkedIssueId(key: string): string {
  return `00000000-0000-4000-8000-${(key.split('-').at(-1) ?? '').padStart(12, '0')}`;
}

interface LinkedCard extends BoardCard {
  issue: {
    key: string;
    status: CardTrackerState['status'];
    readMinutesAgo: number;
    missing?: boolean;
    withoutUrl?: boolean;
  };
}

const LINKED: readonly LinkedCard[] = [
  {
    key: 'linked-fresh',
    number: 1,
    type: 'bug',
    title: 'Gift card balance on the receipt',
    status: 'todo',
    priority: 'high',
    description:
      '**What happens.** The balance is missing on the printed receipt.\n\nExpected: the balance stands under the total.',
    issue: {
      key: 'ENG-120',
      status: { name: 'Todo', kind: 'open' },
      readMinutesAgo: 4,
    },
  },
  {
    key: 'linked-stale',
    number: 2,
    type: 'improvement',
    title: 'Slow search on the catalogue page',
    status: 'in_review',
    description: 'The first search of a session takes four seconds.',
    report: {
      markdown:
        '## Result\n\nThe first search now answers in 300 ms.\n\n- The index is read once per session\n- Checked on the catalogue page with 12 000 products',
      reportedAt: new Date(Date.now() - 50 * MINUTE),
    },
    issue: {
      key: 'ENG-121',
      status: { name: 'In Progress', kind: 'started' },
      readMinutesAgo: 6 * 24 * 60,
    },
  },
  {
    key: 'linked-missing',
    number: 3,
    title: 'Drop the old coupon field',
    status: 'todo',
    description: 'Nobody uses it since the new checkout.',
    issue: {
      key: 'ENG-122',
      status: { name: 'Todo', kind: 'open' },
      readMinutesAgo: 90,
      missing: true,
    },
  },
  {
    key: 'linked-long',
    number: 4,
    type: 'feature',
    title:
      'Move the image proxy to the new region without a break for the shops that still ask for the old address',
    status: 'in_progress',
    labels: ['infrastructure', 'release'],
    issue: {
      key: 'PLATFORMINFRA-10482',
      status: { name: 'Waiting for the design review', kind: 'started' },
      readMinutesAgo: 26 * 60,
    },
  },
  {
    key: 'linked-done',
    number: 5,
    title: 'Two-line product names on the invoice',
    status: 'done',
    issue: {
      key: 'ENG-124',
      status: { name: 'Done', kind: 'done' },
      readMinutesAgo: 9 * 24 * 60,
      withoutUrl: true,
    },
  },
  {
    key: 'linked-in-epic',
    number: 11,
    epic: 'linked-epic',
    title: 'Show the delivery date on the order page',
    status: 'todo',
    issue: {
      key: 'ENG-125',
      status: { name: 'Todo', kind: 'open' },
      readMinutesAgo: 200,
    },
  },
];

/** Cards an agent filed from an issue's key before tasks could be linked: one for ENG-131 and two for ENG-119. */
const FILED: readonly (BoardCard & { sourceRef: string })[] = [
  {
    key: 'filed-once',
    number: 7,
    title: 'Empty state for saved carts',
    status: 'backlog',
    sourceRef: 'eng-131',
  },
  {
    key: 'filed-twice-1',
    number: 8,
    type: 'bug',
    title: 'Rounding of the discount',
    status: 'todo',
    sourceRef: 'ENG-119',
  },
  {
    key: 'filed-twice-2',
    number: 9,
    type: 'bug',
    title: 'Rounding of the discount (again)',
    status: 'backlog',
    sourceRef: 'https://linear.app/acme/issue/ENG-119/rounding-of-the-discount',
  },
];

function patchCard(em: EntityManager, key: string, patch: Partial<Task>): void {
  const task = em.getUnitOfWork().getById(Task, boardCardId(key));
  if (task === undefined) {
    throw new Error(`the card ${key} was not written before it was linked`);
  }
  Object.assign(task, patch);
}

/** A board of tasks taken from the tracker `scripts/stand/fake-tracker.mjs` serves, in every state a linked task has, and an empty board beside it. */
export function writeLinkedTasks(
  em: EntityManager,
  _cwd: string,
  userDataDir: string,
): void {
  const at = new Date();
  const web = writeBoardProject(
    em,
    {
      key: 'linked-web',
      name: 'Acme web',
      taskKey: 'WEB',
      folder: standProjectFolder(userDataDir, 'linked-web'),
      taskCounter: 11,
      autopilotEnabled: false,
    },
    at,
  );
  writeBoardProject(
    em,
    {
      key: 'linked-mobile',
      name: 'Acme mobile',
      taskKey: 'MOB',
      folder: standProjectFolder(userDataDir, 'linked-mobile'),
      taskCounter: 0,
      autopilotEnabled: false,
    },
    at,
  );
  writeBoardCard(
    em,
    web,
    {
      key: 'linked-epic',
      number: 6,
      type: 'epic',
      title: 'Delivery dates everywhere',
      status: 'in_progress',
      unstarted: true,
    },
    at,
  );
  for (const { issue, ...card } of LINKED) {
    writeBoardCard(em, web, { ...card, unstarted: true }, at);
    const state: CardTrackerState = {
      status: issue.status,
      readAt: new Date(
        at.getTime() - issue.readMinutesAgo * MINUTE,
      ).toISOString(),
      missing: issue.missing === true,
      cut: false,
      connection: { projectId: null, name: 'linear' },
    };
    patchCard(em, card.key, {
      sourceRef: issue.key,
      trackerKind: 'linear',
      trackerIssueId: linkedIssueId(issue.key),
      trackerUrl:
        issue.withoutUrl === true
          ? null
          : `https://linear.app/acme/issue/${issue.key}`,
      trackerState: JSON.stringify(state),
    });
  }
  for (const { sourceRef, ...card } of FILED) {
    writeBoardCard(em, web, { ...card, unstarted: true }, at);
    patchCard(em, card.key, { sourceRef });
  }
  writeBoardCard(
    em,
    web,
    {
      key: 'linked-own',
      number: 10,
      title: 'Release dashboard for v2.4',
      status: 'todo',
      unstarted: true,
    },
    at,
  );
}
