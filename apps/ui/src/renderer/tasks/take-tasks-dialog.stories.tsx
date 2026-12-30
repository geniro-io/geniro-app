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
  anIssue('ENG-147', { title: 'Show the delivery date in the cart' }),
  anIssue('ENG-151', {
    title:
      'Refund email goes out twice when the shopper opened the payment step in a second tab and came back to the first one',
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
    reading: { own, found: null, ticked, failed },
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
        landsIn="Later"
        identifierOf={() => null}
        onAdded={nothing}
        onOpenConnections={nothing}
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
