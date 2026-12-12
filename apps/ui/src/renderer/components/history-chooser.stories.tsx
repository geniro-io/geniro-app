import type { Meta, StoryObj } from '@storybook/react-vite';
import { Plus } from 'lucide-react';

import { HistoryChooser, type HistoryEntry } from './history-chooser';

const ENTRIES: HistoryEntry[] = [
  {
    id: 'chat-4',
    createdAt: '2026-12-11T15:20:00.000Z',
    archived: false,
    working: true,
    detail: 'Claude Code · claude-opus-5-5',
  },
  {
    id: 'chat-3',
    createdAt: '2026-12-08T09:05:00.000Z',
    archived: false,
    working: false,
    detail: 'Codex · gpt-5',
  },
  {
    id: 'chat-2',
    createdAt: '2026-12-02T18:40:00.000Z',
    archived: true,
    working: false,
    detail: 'Claude Code · default model',
  },
  {
    id: 'chat-1',
    createdAt: '2026-11-21T11:00:00.000Z',
    archived: true,
    working: false,
    detail: 'Cursor · default model',
  },
  {
    id: 'chat-0',
    createdAt: '2026-11-10T08:30:00.000Z',
    archived: false,
    working: false,
    detail: 'Claude Code · claude-sonnet-5-5',
  },
];

const meta = {
  title: 'Components/HistoryChooser',
  component: HistoryChooser,
  decorators: [(story) => <div className="h-[520px]">{story()}</div>],
  parameters: {
    docs: {
      description: {
        component:
          'A dialog, portalled to the body: it follows the toolbar’s theme.',
      },
    },
  },
  args: {
    entries: ENTRIES,
    slot: 'change-chat',
    copy: {
      title: 'Change with chat',
      intro:
        'Platform team has been changed with chat before. Continue the latest chat, or start a new one with the agent and model you pick.',
      latestHeading: (date) => `Chat from ${date}`,
      openTitle: 'Open this chat',
      restoreTitle: 'Bring this chat back from the archive and open it',
      newLabel: 'New chat',
      newIcon: Plus,
      newTitle: 'Set up a new chat; this one stays in the history',
      earlierHeading: 'Earlier chats',
      noun: 'chats',
    },
    onClose: () => undefined,
    onOpen: () => undefined,
    onNew: () => undefined,
  },
} satisfies Meta<typeof HistoryChooser>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The latest working, earlier ones settled and archived, past Show all. */
export const WithHistory: Story = {};

/** The latest is archived: its press restores it. */
export const LatestArchived: Story = {
  args: { entries: ENTRIES.slice(2) },
};

/** One earlier chat: no history list. */
export const OnlyOne: Story = {
  args: { entries: ENTRIES.slice(1, 2) },
};
