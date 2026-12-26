import type { Meta, StoryObj } from '@storybook/react-vite';

import { GoalEventLine } from './goal-event-row';
import type { GoalEventView } from './system-row-view';

const EVENTS: GoalEventView[] = [
  { kind: 'check_passed', title: 'Check passed', detail: 'All tests pass' },
  {
    kind: 'check_failed',
    title: 'Check failed',
    detail: 'One charge per order under retries · exit 1',
  },
  {
    kind: 'out_of_date',
    title: '2 proofs are out of date',
    detail: 'the code changed in e4f5a6b',
  },
  {
    kind: 'confirm_asked',
    title: 'Needs your confirmation',
    detail: 'The new payment form looks like the design',
  },
  { kind: 'goal_changed', title: 'Mira changed a check', detail: 'Types' },
  { kind: 'goal_dropped', title: 'Mira dropped a goal', detail: 'Refunds' },
  { kind: 'goal_removed', title: 'Mira removed a goal', detail: null },
  { kind: 'goal_reopened', title: 'Mira reopened a goal', detail: 'Refunds' },
  {
    kind: 'success_refused',
    title: 'Success not recorded',
    detail: '1 of 4 goals is not proven',
  },
];

const meta = {
  title: 'Chats/GoalEventRow',
  parameters: { layout: 'fullscreen' },
  component: GoalEventLine,
  args: { event: EVENTS[0]!, time: '15:41' },
  render: () => (
    <div className="flex w-[560px] max-w-full flex-col gap-2 bg-background p-4 text-foreground">
      {EVENTS.map((event) => (
        <GoalEventLine key={event.kind} event={event} time="15:41" />
      ))}
    </div>
  ),
} satisfies Meta<typeof GoalEventLine>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Events: Story = {};

export const EventsDark: Story = { globals: { theme: 'dark' } };
