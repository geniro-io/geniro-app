import type { Meta, StoryObj } from '@storybook/react-vite';
import { Archive, GitPullRequest, Palette, Pencil, Pin } from 'lucide-react';
import { useRef, useState } from 'react';

import { ThemePair } from '../../__stories__/sheet';
import { Button } from './button';
import { Menu, type MenuGroup } from './menu';

const SHEET_GROUPS: MenuGroup[] = [
  {
    items: [
      { value: 'rename', label: 'Rename', icon: <Pencil />, shortcut: 'F2' },
      { value: 'pin', label: 'Pin', icon: <Pin />, checked: true },
      {
        value: 'colour',
        label: 'Change colour',
        icon: <Palette />,
        submenu: [
          {
            items: [
              { value: 'blue', label: 'Blue', accent: 'blue' },
              { value: 'green', label: 'Green', accent: 'green' },
              { value: 'orange', label: 'Orange', accent: 'orange' },
            ],
          },
        ],
      },
      {
        value: 'pull-request',
        label: 'Open pull request',
        icon: <GitPullRequest />,
        disabled: true,
      },
    ],
  },
  {
    items: [
      {
        value: 'archive',
        label: 'Archive',
        icon: <Archive />,
        tone: 'destructive',
      },
    ],
  },
];

const AGENT_GROUPS: MenuGroup[] = [
  {
    label: 'Agents',
    items: [
      { value: 'claude', label: 'Claude' },
      { value: 'cursor', label: 'Cursor', hint: 'ACP' },
    ],
  },
  {
    label: 'Teams',
    items: [{ value: 'team:dev-team', label: 'Dev team' }],
  },
  {
    items: [{ value: 'new', label: 'New configuration…', action: true }],
  },
];

function MenuDemo(): React.JSX.Element {
  const [open, setOpen] = useState(true);
  const [value, setValue] = useState('claude');
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  return (
    <div className="relative inline-block">
      <Button
        ref={triggerRef}
        variant="outline"
        onClick={() => setOpen((current) => !current)}>
        {value}
      </Button>
      <Menu
        open={open}
        groups={AGENT_GROUPS}
        value={value}
        side="bottom"
        // Load-bearing: the outside-click guard falls back to a
        // `[data-menu-trigger]` lookup, which `Button` does not carry, so
        // without the ref a press on the trigger closes the menu and the
        // click reopens it.
        triggerRef={triggerRef}
        onSelect={setValue}
        onClose={() => setOpen(false)}
      />
    </div>
  );
}

const meta = {
  title: 'Primitives/Menu',
  component: Menu,
  args: {
    open: true,
    groups: SHEET_GROUPS,
    onSelect: () => {},
    onClose: () => {},
  },
} satisfies Meta<typeof Menu>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {
  render: () => <MenuDemo />,
};

/** Open by default: icons, a shortcut, a checked row, a submenu, a disabled row and a destructive row set apart. */
export const Sheet: Story = {
  render: () => (
    <ThemePair>
      <div className="h-[190px] w-[230px]">
        <div className="relative -mt-[6px]">
          <Menu
            open
            groups={SHEET_GROUPS}
            side="bottom"
            align="start"
            onSelect={() => {}}
            onClose={() => {}}
          />
        </div>
      </div>
    </ThemePair>
  ),
};
