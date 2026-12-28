import type { Meta, StoryObj } from '@storybook/react-vite';
import { Hexagon, KanbanSquare } from 'lucide-react';
import { useState } from 'react';

import { PhoneWidth, ThemePair } from '../__stories__/sheet';
import type { AppView } from './nav-rail';
import { PagePartsContext, SectionNavContext } from './section-nav';
import { SectionTabs } from './section-tabs';

function Tabs({ start }: { start: AppView }): React.JSX.Element {
  const [view, setView] = useState(start);
  return (
    <SectionNavContext.Provider
      value={{
        onNavigate: setView,
        counts: { knowledge: 2, scheduled: 1 },
        details: { knowledge: '2 to review' },
      }}>
      <SectionTabs view={view} />
    </SectionNavContext.Provider>
  );
}

const meta = {
  title: 'Components/SectionTabs',
  component: SectionTabs,
  args: { view: 'agents' },
} satisfies Meta<typeof SectionTabs>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Sheet: Story = {
  render: () => (
    <ThemePair surface="page" className="w-[460px]">
      <div className="flex flex-col gap-4">
        <Tabs start="agents" />
        <Tabs start="tasks" />
      </div>
    </ThemePair>
  ),
};

function TabsWithParts(): React.JSX.Element {
  const [part, setPart] = useState('tasks');
  return (
    <PagePartsContext.Provider
      value={{
        view: 'tasks',
        parts: [
          { id: 'tasks', label: 'Tasks', icon: KanbanSquare, waits: false },
          { id: 'epics', label: 'Initiatives', icon: Hexagon, waits: true },
        ],
        current: part,
        onSelect: setPart,
      }}>
      <Tabs start="tasks" />
    </PagePartsContext.Provider>
  );
}

/** Tasks draws its initiatives as a tab of their own in a phone-wide window. */
export const PhoneParts: Story = {
  render: () => (
    <PhoneWidth>
      <TabsWithParts />
    </PhoneWidth>
  ),
};

export const Phone: Story = {
  render: () => (
    <PhoneWidth>
      <Tabs start="agents" />
    </PhoneWidth>
  ),
};
