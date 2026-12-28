import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';

import { ThemePair } from '../__stories__/sheet';
import type { AppView } from './nav-rail';
import { SectionColumn } from './section-column';

function Column({ start }: { start: AppView }): React.JSX.Element {
  const [view, setView] = useState(start);
  return (
    <SectionColumn
      view={view}
      counts={{ knowledge: 2, scheduled: 12 }}
      details={{ knowledge: '2 documents to review' }}
      onOpenPage={setView}
      onHide={() => undefined}
    />
  );
}

const meta = {
  title: 'Components/SectionColumn',
  component: SectionColumn,
  args: { view: 'tasks', onOpenPage: () => undefined, onHide: () => undefined },
} satisfies Meta<typeof SectionColumn>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The menus of both sections that have several pages. */
export const Sheet: Story = {
  render: () => (
    <ThemePair surface="page" className="flex h-[320px] gap-[24px]">
      <Column start="tasks" />
      <Column start="knowledge" />
    </ThemePair>
  ),
};
