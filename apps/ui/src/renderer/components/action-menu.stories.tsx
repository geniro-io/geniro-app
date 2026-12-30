import type { Meta, StoryObj } from '@storybook/react-vite';
import { useRef, useState } from 'react';

import { ActionMenu } from './action-menu';
import { Button } from './ui/button';
import type { MenuGroup } from './ui/menu';

const noop = (): void => {};

const GROUPS: MenuGroup[] = [
  {
    items: [
      { value: 'import', label: 'Import notes…' },
      { value: 'export', label: 'Export notes…', disabled: true },
      {
        value: 'follow',
        label: 'Follow this',
        subLabel: 'Not saved yet',
        subTone: 'attention',
        checked: true,
      },
      { value: 'forget', label: 'Forget all notes…', tone: 'destructive' },
    ],
  },
];

/** Narrow the window below the phone breakpoint to see the sheet. */
function Opened({ groups }: { groups: MenuGroup[] }): React.JSX.Element {
  const [open, setOpen] = useState(true);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  return (
    <>
      <Button
        ref={triggerRef}
        variant="secondary"
        onClick={() => setOpen((current) => !current)}>
        More about notes
      </Button>
      <ActionMenu
        open={open}
        title="More about notes"
        groups={groups}
        triggerRef={triggerRef}
        className="w-56 min-w-0"
        onSelect={() => setOpen(false)}
        onClose={() => setOpen(false)}
      />
    </>
  );
}

const meta = {
  title: 'Components/ActionMenu',
  component: ActionMenu,
  args: {
    open: true,
    title: 'More about notes',
    groups: GROUPS,
    triggerRef: { current: null },
    onSelect: noop,
    onClose: noop,
  },
  render: (args) => <Opened groups={args.groups} />,
  decorators: [(story) => <div className="h-[320px] p-[12px]">{story()}</div>],
} satisfies Meta<typeof ActionMenu>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
