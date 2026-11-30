import type { Meta, StoryObj } from '@storybook/react-vite';

import { ThoughtFor } from './live-row';
import { ThinkingDisclosure } from './thinking-block';

const REASONING =
  'The key should belong to the order plus an attempt group: retries inside one group reuse it, a manual re-charge starts a new group.';

const meta = {
  title: 'Chats/ThinkingDisclosure',
  component: ThinkingDisclosure,
  args: {
    text: REASONING,
    lead: <ThoughtFor ms={12_000} />,
    memoryKey: 'story:thinking-folded',
    children: (
      <div className="whitespace-pre-wrap italic break-words">{REASONING}</div>
    ),
  },
  decorators: [
    (story) => (
      <div className="w-[720px] bg-background p-5">
        <div className="flex w-full flex-col gap-3">{story()}</div>
      </div>
    ),
  ],
} satisfies Meta<typeof ThinkingDisclosure>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Folded: Story = {
  args: {
    text: REASONING,
    label:
      'weighing whether the idempotency key belongs to the order or to the attempt',
  },
};

export const Expanded: Story = {
  args: {
    memoryKey: 'story:thinking-expanded',
    text: `${REASONING} `.repeat(4),
    lead: <ThoughtFor ms={12_000} />,
  },
  play: async ({ canvasElement }) => {
    canvasElement.querySelector<HTMLButtonElement>('button')?.click();
  },
};
