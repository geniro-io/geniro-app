import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';

import { anIssue, issuesOf, LINEAR } from './__tests__/tracker-fixtures';
import { TakeTasksDialog } from './take-tasks-dialog';
import { trackerProblem } from './tracker-words';
import type { SourceReading, TakeTasksApi } from './use-take-tasks';

const meta: Meta<typeof TakeTasksDialog> = {
  title: 'Tasks/TakeTasksDialog',
  component: TakeTasksDialog,
};
export default meta;

const WEB = { id: 'web', name: 'acme-web' };

const ISSUES = [
  anIssue('ENG-151', {
    title: 'Refund email goes out twice',
    status: { name: 'In Progress', kind: 'started' },
    stage: 'started',
    priority: 'urgent',
    type: 'bug',
    labels: ['payments'],
    dueDate: '2026-12-31',
    description:
      'A shopper who gets a refund receives the confirmation email twice.\n\n**Steps**\n\n1. Open a paid order and press **Refund**\n2. Look at the shopper’s inbox\n\n**Expected:** one email for each refund.',
  }),
  anIssue('ENG-147', {
    title: 'Show the delivery date in the cart',
    priority: 'high',
    type: 'feature',
    labels: ['delivery'],
  }),
  anIssue('ENG-160', {
    title:
      'Remember the last used address when the shopper opened the payment step in a second tab, came back to the first one and changed the country before paying',
    priority: 'medium',
    type: 'improvement',
    description: null,
  }),
  anIssue('ENG-142', {
    title: 'Checkout loses the cart after sign-in',
    cards: [
      {
        taskId: 't12',
        identifier: 'WEB-12',
        projectId: 'web',
        projectName: 'acme-web',
        linked: true,
      },
    ],
  }),
];

function Window({
  own,
  failed = new Map(),
}: {
  own: SourceReading['own'];
  failed?: SourceReading['failed'];
}): React.JSX.Element {
  const [ticked, setTicked] = useState<ReadonlySet<string>>(
    new Set(['id-ENG-147']),
  );
  const nothing = (): void => undefined;
  const take: TakeTasksApi = {
    open: true,
    projectId: WEB.id,
    choosesProject: false,
    connections: [LINEAR],
    listProblem: null,
    source: LINEAR,
    blocked: null,
    reading: {
      own,
      found: null,
      ticked,
      unadded: new Set(failed.keys()),
      failed,
    },
    listing: false,
    adding: false,
    outcome: failed.size === 0 ? null : '1 of 2 added · 1 failed',
    show: nothing,
    close: nothing,
    pickProject: nothing,
    pickSource: nothing,
    search: nothing,
    retry: nothing,
    toggle: (id) =>
      setTicked((held) => {
        const next = new Set(held);
        if (!next.delete(id)) {
          next.add(id);
        }
        return next;
      }),
    add: () => Promise.resolve(null),
  };
  return (
    <div className="h-[620px]">
      <TakeTasksDialog
        take={take}
        projects={[WEB]}
        colorOf={() => 'purple'}
        landsIn="Later"
        identifierOf={() => null}
        onAdded={nothing}
        onOpenTask={nothing}
        onOpenConnections={nothing}
        onOpenIntegrations={nothing}
      />
    </div>
  );
}

/** The window stands over the page, so it follows the toolbar's theme. */
export const Filled: StoryObj = {
  render: () => <Window own={{ state: 'read', answer: issuesOf(ISSUES) }} />,
};

export const Reading: StoryObj = {
  render: () => <Window own={{ state: 'reading' }} />,
};

export const Empty: StoryObj = {
  render: () => <Window own={{ state: 'read', answer: issuesOf([]) }} />,
};

/** After a change of the project: nothing is read until the press. */
export const NotLoaded: StoryObj = {
  render: () => <Window own={null} />,
};

/** Nothing but the title, the status and the key came: no empty column, pill or dash stands for the rest. */
export const FewFields: StoryObj = {
  render: () => (
    <Window
      own={{
        state: 'read',
        answer: issuesOf(
          ['ENG-73', 'ENG-88'].map((key) =>
            anIssue(key, {
              description: undefined,
              priority: undefined,
              type: undefined,
              labels: undefined,
              dueDate: undefined,
              updatedAt: null,
            }),
          ),
        ),
      }}
    />
  ),
};

/** The same key on two sites of one Jira sign-in. */
export const SeveralSites: StoryObj = {
  render: () => (
    <Window
      own={{
        state: 'read',
        answer: issuesOf(
          ['Acme', 'Acme Labs'].map((site) =>
            anIssue('SHOP-88', { id: `${site}-88`, site }),
          ),
        ),
      }}
    />
  ),
};

export const NoAnswer: StoryObj = {
  render: () => (
    <Window
      own={{
        state: 'failed',
        problem: trackerProblem('TRACKER_NO_ANSWER', 'Linear', {
          remote: false,
          project: WEB.name,
        }),
      }}
    />
  ),
};

export const PartlyFailed: StoryObj = {
  render: () => (
    <Window
      own={{ state: 'read', answer: issuesOf(ISSUES) }}
      failed={new Map([['id-ENG-147', 'No answer from Linear']])}
    />
  ),
};
