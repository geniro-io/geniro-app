import type { HostQuestion } from '../../v1/agents/chat.types';
import { relayIdOf, type Writing } from './stand-manager-starts-requests';
import { ago, doneRow, type Thread } from './stand-manager-starts-roster';
import {
  questionRequestId,
  type ThreadSpec,
  writeThread,
} from './stand-manager-starts-threads';
import { PLAIN_CLAUDE } from './stand-manager-starts-world';

const LOGIN_QUESTIONS: HostQuestion[] = [
  {
    header: 'Return page',
    question: 'Which page should a customer return to after signing in?',
    multiSelect: false,
    options: [
      { label: 'The last page', description: 'Where they were before.' },
      { label: 'The home page', description: 'The same page for everyone.' },
    ],
  },
];

const ANALYTICS_QUESTIONS: HostQuestion[] = [
  {
    header: 'Provider',
    question: 'Which analytics provider should the shop keep?',
    multiSelect: false,
    options: [
      { label: 'Plausible', description: 'No cookie banner needed.' },
      { label: 'Matomo', description: 'Runs on our own server.' },
    ],
  },
];

const EXPORT_REPORT =
  'Exported 214 invoices to one spreadsheet, sorted by date.';

/** The thread a live turn leaves waiting on a permission to run a command (`boot.mjs`). */
const PERMISSION_THREAD = 'webhooks';

/**
 * Threads the manager never started: two asking, one a live turn leaves on a
 * permission, one finished.
 */
export function writeForeignThreads(writing: Writing): Thread {
  const { em, projects, roster, feed } = writing;
  const write = (spec: Omit<ThreadSpec, 'runsAs'>): Thread => {
    writeThread(em, { ...spec, runsAs: PLAIN_CLAUDE });
    return roster.join(spec.key, spec.title, 'auto', ago(spec.minutesAgo));
  };
  const asking = [
    {
      thread: write({
        key: 'login-loop',
        title: 'Fix the login redirect loop',
        brief:
          'Signed-in customers are sent to the sign-in page again and again.',
        project: projects.shop,
        minutesAgo: 45,
        standing: { kind: 'asking', questions: LOGIN_QUESTIONS },
      }),
      questions: LOGIN_QUESTIONS,
    },
    {
      thread: write({
        key: 'analytics',
        title: 'Choose the analytics provider',
        brief: 'Compare the two providers we trialled and pick one.',
        project: projects.billing,
        minutesAgo: 35,
        standing: { kind: 'asking', questions: ANALYTICS_QUESTIONS },
      }),
      questions: ANALYTICS_QUESTIONS,
    },
  ];
  feed.at(34);
  for (const { thread, questions } of asking) {
    feed.relayedQuestion(relayIdOf(thread.key), {
      threadRunId: thread.runId,
      threadRequestId: questionRequestId(thread.key),
      handle: thread.handle,
      threadTitle: thread.title,
      questions,
    });
  }
  write({
    key: PERMISSION_THREAD,
    title: 'Migrate billing webhooks to v2',
    brief: 'Move the billing webhooks to v2 and keep the old handlers.',
    project: projects.billing,
    minutesAgo: 30,
    standing: {
      kind: 'idle',
      words: 'The handlers are ported; the migration on staging is next.',
    },
  });
  const exported = write({
    key: 'invoice-export',
    title: 'Export last month’s invoices',
    brief: 'Export last month’s invoices for the accountant.',
    project: projects.billing,
    minutesAgo: 25,
    standing: {
      kind: 'finished',
      summary: 'Last month’s invoices are exported.',
      report: EXPORT_REPORT,
    },
  });
  feed.at(24);
  feed.threadDone(`${exported.handle} is done`, [
    doneRow(exported, EXPORT_REPORT),
  ]);
  return exported;
}

/** A thread that failed and then finished: its first two rows. */
export function writeCouponRows(
  { feed }: Writing,
  coupons: Thread,
  minutesAgo: number,
): void {
  feed.at(minutesAgo - 6);
  feed.threadDone(`${coupons.handle} failed`, [
    doneRow(coupons, null, { failed: true }),
  ]);
  feed.at(minutesAgo - 10);
  feed.threadDone(`${coupons.handle} is done`, [
    doneRow(coupons, 'The coupons now apply in the right order.', {
      previous: {
        answered: {
          text: 'Try again, the test data is fixed now.',
          at: ago(minutesAgo - 8).toISOString(),
        },
      },
    }),
  ]);
}

/** The same thread's later ending, and one row for two threads at once. */
export function writeLaterRows(
  { feed }: Writing,
  coupons: Thread,
  priceCheck: Thread,
  exported: Thread,
): void {
  feed.at(20);
  feed.threadDone(`${coupons.handle} is done`, [
    doneRow(coupons, 'Gift cards stack with coupons too.', {
      previous: {
        answered: {
          text: 'Also cover the gift card case.',
          at: ago(22).toISOString(),
        },
      },
    }),
  ]);
  feed.at(18);
  feed.threadDone(`${priceCheck.handle} is done ${exported.handle} is done`, [
    doneRow(priceCheck, 'The three prices are listed with their sources.'),
    doneRow(exported, EXPORT_REPORT),
  ]);
}
