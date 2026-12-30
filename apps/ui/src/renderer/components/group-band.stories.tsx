import type { Meta, StoryObj } from '@storybook/react-vite';
import { Plus } from 'lucide-react';
import { useState } from 'react';

import { GroupBand, GroupBandSkeleton } from './group-band';
import { AvatarStack } from './member-avatar';
import { Button } from './ui/button';
import { Skeleton } from './ui/skeleton';

function Folding(
  props: Omit<React.ComponentProps<typeof GroupBand>, 'open' | 'onToggle'>,
): React.JSX.Element {
  const [open, setOpen] = useState(true);
  return (
    <section>
      <GroupBand {...props} open={open} onToggle={() => setOpen(!open)} />
      {open ? <p className="px-[34px] py-[10px]">Rows</p> : null}
    </section>
  );
}

const meta = {
  title: 'Components/GroupBand',
  component: Folding,
  args: { label: 'The same in every project', note: 3 },
} satisfies Meta<typeof Folding>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const WithFaces: Story = {
  args: {
    label: 'Dev Team',
    note: '7 agents',
    icon: (
      <AvatarStack
        size={20}
        max={4}
        total={7}
        ringClassName="ring-muted"
        people={['Ada', 'Linus', 'Grace', 'Margaret'].map((name) => ({
          key: name,
          name,
        }))}
      />
    ),
  },
};

export const WithAction: Story = {
  args: {
    label: 'In progress',
    note: 12,
    action: (
      <Button variant="ghost" size="icon" aria-label="Add">
        <Plus />
      </Button>
    ),
  },
};

export const LongName: Story = {
  args: {
    label:
      'A team whose name says at length everything it is for and everyone in it',
    note: '7 agents',
  },
  decorators: [(story) => <div className="w-[360px]">{story()}</div>],
};

export const Loading: Story = {
  render: () => (
    <GroupBandSkeleton>
      <Skeleton className="w-[120px]" />
    </GroupBandSkeleton>
  ),
};
