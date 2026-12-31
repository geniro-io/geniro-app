import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';

import { ListPager } from './list-pager';

function Stepping({ total }: { total: number }): React.JSX.Element {
  const [index, setIndex] = useState(0);
  return (
    <ListPager
      what="task"
      place={{
        label: 'Tasks',
        index,
        total,
        onPrevious: index === 0 ? null : () => setIndex(index - 1),
        onNext: index === total - 1 ? null : () => setIndex(index + 1),
      }}
    />
  );
}

const meta = {
  title: 'Components/ListPager',
  component: ListPager,
  args: { place: null, what: 'task' },
} satisfies Meta<typeof ListPager>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Steps: Story = {
  render: () => (
    <div className="flex flex-col items-start gap-4">
      <Stepping total={13} />
      <Stepping total={1} />
    </div>
  ),
};
