import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';

import {
  inboxStoreOf,
  inboxViewOf,
  type InboxViewOverrides,
} from '../__fixtures__/inbox-store';
import { ThemePair } from '../__stories__/sheet';
import { Button } from '../components/ui/button';
import { InboxCardsToggle, InboxStack } from './inbox-stack';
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
  filter = 'all',
  hidden = false,
  width = 300,
}: {
  view: InboxViewOverrides;
  filter?: string;
  hidden?: boolean;
  width?: number;
}): React.JSX.Element {
  const [store] = useState(() => inboxStoreOf(view));
  return (
    <ul className="m-0 p-0" style={{ width }}>
      <InboxStack store={store} filter={filter} hidden={hidden} />
    </ul>
  );
}

function Toggle({
  view,
  initiallyHidden,
}: {
  view: InboxViewOverrides;
  initiallyHidden: boolean;
}): React.JSX.Element {
  const [store] = useState(() => inboxStoreOf(view));
  const [hidden, setHidden] = useState(initiallyHidden);
  return (
    <div className="flex items-center gap-3">
      <InboxCardsToggle store={store} hidden={hidden} onChange={setHidden} />
    </div>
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
        <Stack view={MANY} filter="waiting" />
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
        <Toggle view={MANY} initiallyHidden={false} />
        <Toggle view={MANY} initiallyHidden />
        <Toggle view={LATER} initiallyHidden />
      </div>
    </ThemePair>
  ),
};

/** The narrowest the chat list goes: the verb drops and fewer options fit. */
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
