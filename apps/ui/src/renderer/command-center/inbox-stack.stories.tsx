import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';

import {
  inboxStoreOf,
  inboxViewOf,
  type InboxViewOverrides,
} from '../__fixtures__/inbox-store';
import { ThemePair } from '../__stories__/sheet';
import { Button } from '../components/ui/button';
import { InboxStack } from './inbox-stack';
import type { InboxStackView } from './inbox-words';

const QUESTION: InboxStackView = {
  key: 'request:t1:q-1',
  kind: 'question',
  face: null,
  who: 'Claude',
  verb: 'asks',
  at: '2026-11-27T10:00:00.000Z',
  line: 'Which colour should the billing export use when the account is suspended?',
  title: 'Billing export',
  projectColor: null,
  options: ['Red', 'Blue', 'Keep the current one', 'Ask later'],
  urgent: true,
  still: null,
  behind: ['approval', 'decision', 'failed'],
};

const FAILED_CARD: InboxStackView = {
  ...QUESTION,
  key: 'failed:t2',
  kind: 'failed',
  verb: 'failed',
  line: 'The build broke: two specs fail after the upgrade.',
  title: 'Upgrade dependencies',
  options: [],
  still: null,
  behind: [],
};

const ONE: InboxViewOverrides = {
  stack: FAILED_CARD,
  counts: { needsYou: 1, failed: 1 },
};

const MANY: InboxViewOverrides = {
  stack: QUESTION,
  counts: {
    needsYou: 4,
    later: 2,
    questions: 1,
    approvals: 1,
    decisions: 1,
    failed: 1,
    reviews: 2,
  },
};

const LATER: InboxViewOverrides = {
  stack: {
    ...FAILED_CARD,
    kind: 'review',
    verb: 'to review',
    line: 'Memory to review',
    urgent: false,
  },
  counts: { later: 2, reviews: 2 },
};

function Stack({
  view,
  hidden = false,
  width = 300,
}: {
  view: InboxViewOverrides;
  hidden?: boolean;
  width?: number;
}): React.JSX.Element {
  const [store] = useState(() => inboxStoreOf(view));
  return (
    <ul className="m-0 p-0" style={{ width }}>
      <InboxStack store={store} filter="all" hidden={hidden} />
    </ul>
  );
}

const meta = { title: 'Command center/InboxStack' } satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  render: () => (
    <ThemePair surface="side">
      <div className="flex flex-col gap-4">
        <Stack view={MANY} />
        <Stack view={ONE} />
        <Stack view={LATER} />
        <Stack
          view={{ loaded: false, failure: 'The board could not be read.' }}
        />
        <Stack
          view={{
            ...LATER,
            loaded: false,
            failure: 'The board could not be read.',
          }}
        />
      </div>
    </ThemePair>
  ),
};

/** The narrowest the chat list goes: fewer options fit. */
export const Narrow: Story = {
  render: () => <Stack view={MANY} width={220} />,
};

function Emptied(): React.JSX.Element {
  const [store] = useState(() => inboxStoreOf(ONE));
  return (
    <div className="flex w-[300px] flex-col items-start gap-3">
      <Button
        type="button"
        variant="secondary"
        size="sm"
        onClick={() => store.view.set(inboxViewOf())}>
        Deal with the last card
      </Button>
      <ul className="m-0 w-full p-0">
        <InboxStack store={store} filter="all" hidden={false} />
      </ul>
    </div>
  );
}

export const AllClear: Story = { render: () => <Emptied /> };
