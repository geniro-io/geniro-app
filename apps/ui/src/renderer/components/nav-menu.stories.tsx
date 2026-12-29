import type { Meta, StoryObj } from '@storybook/react-vite';
import { useEffect, useState } from 'react';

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
  aimedAt,
}: {
  start: AppView;
  foot?: boolean;
  aimedAt?: AppView;
}): React.JSX.Element {
  const [view, setView] = useState(start);
  return (
    <NavMenu
      view={view}
      aimedAt={aimedAt}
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

/** On a section's own page, on a page under it as a tablet's browser draws it, and with the mouse still at rest on the Projects tile of the rail. */
export const Sheet: Story = {
  render: () => (
    <ThemePair className="flex h-[460px] gap-[24px]">
      <Menu start="tasks" />
      <Menu start="knowledge" foot />
      <Menu start="chats" aimedAt="projects" />
    </ThemePair>
  ),
};

function FoldedMenu({ start }: { start: AppView }): React.JSX.Element {
  useState(() => {
    for (const section of ['tasks', 'agents']) {
      localStorage.setItem(`geniro:menu-open:${section}`, '0');
    }
  });
  useEffect(
    () => () => {
      for (const section of ['tasks', 'agents']) {
        localStorage.removeItem(`geniro:menu-open:${section}`);
      }
    },
    [],
  );
  return <Menu start={start} />;
}

/** Both sections folded: each still draws the page on show and counts what waits on the pages it hides. */
export const SectionsFolded: Story = {
  tags: ['!autodocs'],
  render: () => (
    <ThemePair className="flex h-[460px] gap-[24px]">
      <FoldedMenu start="chats" />
      <FoldedMenu start="knowledge" />
    </ThemePair>
  ),
};
