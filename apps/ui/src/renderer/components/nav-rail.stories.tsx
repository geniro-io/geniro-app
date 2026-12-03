import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';

import { NavRail } from './nav-rail';

const meta = {
  title: 'Components/NavRail',
  component: NavRail,
  args: {
    view: 'chats',
    onNavigate: () => undefined,
  },
  render: (args) => {
    const [view, setView] = useState(args.view);
    return (
      <div className="flex h-[620px] w-fit overflow-hidden rounded-lg border border-border">
        <NavRail {...args} view={view} onNavigate={setView} />
      </div>
    );
  },
} satisfies Meta<typeof NavRail>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {};

export const ChatsWaiting: Story = {
  args: { counts: { chats: 3 } },
};

export const SettingsWaiting: Story = {
  args: {
    counts: { chats: 3, settings: 4 },
    details: {
      settings: '1 account needs sign-in · 3 waiting for your review',
    },
  },
};

export const OnTeamsView: Story = {
  args: { view: 'teams' },
};
