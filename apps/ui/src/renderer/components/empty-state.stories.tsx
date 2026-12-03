import type { Meta, StoryObj } from '@storybook/react-vite';
import { Users } from 'lucide-react';

import { ThemePair } from '../__stories__/sheet';
import { EmptyState } from './empty-state';
import { Button } from './ui/button';

const meta = {
  title: 'Components/EmptyState',
  component: EmptyState,
  args: { children: 'No chats yet.' },
} satisfies Meta<typeof EmptyState>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {
  decorators: [
    (story) => (
      <div className="h-40 w-80 rounded-lg border border-border">{story()}</div>
    ),
  ],
};

export const Sheet: Story = {
  render: () => (
    <ThemePair surface="page" className="w-[420px]">
      <div className="flex flex-col">
        <EmptyState>Nothing on this machine is answering yet.</EmptyState>
        <EmptyState
          icon={<Users aria-hidden="true" />}
          heading="No teams yet"
          actions={<Button type="button">New team</Button>}>
          Create one to start composing your agents.
        </EmptyState>
        <EmptyState heading="Nothing matches">
          Try other words, or clear the filters.
        </EmptyState>
      </div>
    </ThemePair>
  ),
};

export const LongMessage: Story = {
  decorators: [
    (story) => (
      <div className="h-40 w-80 rounded-lg border border-border">{story()}</div>
    ),
  ],
  args: {
    children:
      'Nothing on this machine is answering yet — start a chat from the sidebar, or connect to a running daemon.',
  },
};
