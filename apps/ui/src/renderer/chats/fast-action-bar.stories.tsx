import type { Meta, StoryObj } from '@storybook/react-vite';

import type { FastAction } from '../../shared/contracts';
import { FastActionBar } from './fast-action-bar';

const ACTIONS: FastAction[] = [
  {
    id: 'review',
    name: 'Review the pull request',
    description: 'Review the pull request and report the findings.',
  },
  {
    id: 'tests',
    name: 'Write tests for the change',
    description: 'Write tests for the change I made.',
  },
  {
    id: 'explain',
    name: 'Explain this module',
    description: 'Explain what this module does and how it is used.',
  },
];

const meta = {
  title: 'Chats/FastActionBar',
  component: FastActionBar,
  args: {
    actions: ACTIONS,
    onPress: () => undefined,
    onManage: () => undefined,
  },
  decorators: [
    (story) => (
      <div className="w-[640px] bg-background p-3 text-foreground">
        {story()}
      </div>
    ),
  ],
} satisfies Meta<typeof FastActionBar>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The user's fast actions, and Edit at the end. */
export const Actions: Story = {};

/** No fast action yet: one invitation to add the first. */
export const Empty: Story = { args: { actions: [] } };
