import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';

import { MainMenu } from './main-menu';
import type { AppView } from './nav-rail';

const meta = {
  title: 'Components/MainMenu',
  component: MainMenu,
  args: {
    wide: false,
    view: 'scheduled',
    onNavigate: () => undefined,
    onToggle: () => undefined,
    counts: { chats: 28, scheduled: 2, knowledge: 4, settings: 1 },
    footToggle: true,
  },
  render: (args) => {
    const [view, setView] = useState<AppView>(args.view);
    const [wide, setWide] = useState(args.wide);
    return (
      <div className="flex h-[560px] w-[760px] overflow-hidden rounded-card border border-border bg-window">
        <MainMenu
          {...args}
          wide={wide}
          view={view}
          onNavigate={setView}
          onToggle={() => setWide(!wide)}
        />
        <div className="flex-1 bg-background p-[20px] text-[13px] text-muted-foreground">
          The page keeps its place while the menu stands over it.
        </div>
      </div>
    );
  },
} satisfies Meta<typeof MainMenu>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Folded: rest the mouse on the rail, press → on a tile, or tap one. */
export const Folded: Story = {};

export const KeptOpen: Story = { args: { wide: true } };
