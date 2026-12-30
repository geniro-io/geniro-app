import type { Meta, StoryObj } from '@storybook/react-vite';
import { ArrowDownWideNarrow } from 'lucide-react';
import { useState } from 'react';

import { PanelGroup, PanelRow, PanelRows } from '../tasks/board-panel';
import {
  DisplayPanelButton,
  PanelChoices,
  usePanelPages,
} from './display-panel';

const ORDERS = { changed: 'Last changed', name: 'Name' };

function Panel(): React.JSX.Element {
  const [order, setOrder] = useState<keyof typeof ORDERS>('changed');
  const { page, open, back, rootRef } = usePanelPages<'ordering'>();
  return page === null ? (
    <div ref={rootRef}>
      <PanelRows label="Display">
        <PanelGroup>
          <PanelRow
            icon={<ArrowDownWideNarrow />}
            label="Ordering"
            data-panel-row="ordering"
            value={ORDERS[order]}
            opens
            onPress={() => open('ordering')}
          />
        </PanelGroup>
      </PanelRows>
    </div>
  ) : (
    <PanelChoices
      title="Ordering"
      names={ORDERS}
      value={order}
      onBack={back}
      onPick={(next) => {
        setOrder(next);
        back();
      }}
    />
  );
}

const meta = {
  title: 'Components/DisplayPanel',
  component: DisplayPanelButton,
  args: { children: () => <Panel /> },
  decorators: [
    (story) => (
      <div className="@container/page-header flex h-[260px] justify-end p-4">
        {story()}
      </div>
    ),
  ],
} satisfies Meta<typeof DisplayPanelButton>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
