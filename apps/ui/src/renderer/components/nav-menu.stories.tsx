import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';

import { ThemePair } from '../__stories__/sheet';
import { MenuToggle, NavMenu } from './nav-menu';
import type { AppView, NavCounts } from './nav-rail';

const COUNTS: NavCounts = {
  chats: 128,
  knowledge: 4,
  scheduled: 2,
  settings: 1,
};

function Menu({
  start,
  foot = false,
}: {
  start: AppView;
  foot?: boolean;
}): React.JSX.Element {
  const [view, setView] = useState(start);
  return (
    <NavMenu
      view={view}
      onNavigate={setView}
      counts={COUNTS}
      details={{ knowledge: '4 documents to review' }}
      foot={
        foot ? (
          <MenuToggle wide place="foot" onToggle={() => undefined} />
        ) : undefined
      }
    />
  );
}

const meta = {
  title: 'Components/NavMenu',
  component: NavMenu,
  args: { view: 'tasks', onNavigate: () => undefined },
} satisfies Meta<typeof NavMenu>;

export default meta;
type Story = StoryObj<typeof meta>;

/** On a section's own page and on a page under it; the second as a tablet's browser draws it. */
export const Sheet: Story = {
  render: () => (
    <ThemePair className="flex h-[460px] gap-[24px]">
      <Menu start="tasks" />
      <Menu start="knowledge" foot />
    </ThemePair>
  ),
};
