import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';

import {
  BottomSheet,
  type BottomSheetOption,
  BottomSheetOptions,
} from './bottom-sheet';
import { Button } from './button';

const PERIOD_OPTIONS: BottomSheetOption[] = [
  { value: 'forever', label: 'Keep for ever' },
  { value: 'week', label: 'Delete after a week' },
  { value: 'month', label: 'Delete after 30 days' },
  { value: 'year', label: 'Delete after a year' },
];

function ArchivedChatsSheet(): React.JSX.Element {
  const [open, setOpen] = useState(true);
  const [value, setValue] = useState<string | null>('forever');
  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}>
        Archived chats
      </Button>
      <BottomSheet
        open={open}
        onClose={() => setOpen(false)}
        title="Archived chats">
        <BottomSheetOptions
          options={PERIOD_OPTIONS}
          value={value}
          onSelect={(next) => {
            setValue(next);
            setOpen(false);
          }}
        />
      </BottomSheet>
    </>
  );
}

const meta = {
  title: 'Primitives/BottomSheet',
  component: BottomSheet,
  args: {
    open: true,
    onClose: () => {},
    title: 'Archived chats',
    children: null,
  },
  decorators: [(story) => <div className="h-[420px]">{story()}</div>],
} satisfies Meta<typeof BottomSheet>;

export default meta;
type Story = StoryObj<typeof meta>;

/**
 * Portalled to the body, so it follows the catalog's theme toolbar, not
 * ThemePair. On a phone a `Select` opens this list instead of its menu.
 */
export const Playground: Story = {
  parameters: {
    docs: {
      description: {
        story:
          'Dialogs portal to the body, so they follow the catalog’s theme toolbar, not ThemePair.',
      },
    },
  },
  render: () => <ArchivedChatsSheet />,
};

/** The phone's value list: Keep for ever chosen, a check at its right. */
export const Sheet: Story = {
  parameters: {
    docs: {
      description: {
        story:
          'Dialogs portal to the body, so they follow the catalog’s theme toolbar, not ThemePair.',
      },
    },
  },
  render: () => <ArchivedChatsSheet />,
};

/** A list whose rows carry hints: a path's folder, a count, and a greyed row that says where it works. */
export const WithHints: Story = {
  args: { title: 'Folder for new chats' },
  render: (args) => (
    <BottomSheet {...args}>
      <BottomSheetOptions
        options={[
          { value: 'app', label: '…/Geniro/geniro-app', hint: '3 chats' },
          { value: 'site', label: '…/Geniro/geniro-site', hint: '12 chats' },
          {
            value: 'browse',
            label: 'Choose folder…',
            hint: 'On your Mac',
            disabled: true,
          },
        ]}
        value="app"
        onSelect={() => undefined}
      />
    </BottomSheet>
  ),
};

/** A list whose rows say more on a second line, a withheld one why it is withheld. */
export const WithSecondLines: Story = {
  args: { title: 'Runs on' },
  render: (args) => (
    <BottomSheet {...args}>
      <BottomSheetOptions
        options={[
          { value: 'mac', label: 'This Mac' },
          {
            value: 'dev',
            label: 'dev-server-with-a-name-of-more-than-one-line',
            subLabel: 'No answer since 4:13 AM',
          },
          {
            value: 'old',
            label: 'old-server',
            subLabel: 'Needs an update',
            disabled: true,
          },
        ]}
        value="dev"
        onSelect={() => undefined}
      />
    </BottomSheet>
  ),
};

/** A sheet whose picks leave it open: Done in its title row closes it. */
export const WithDone: Story = {
  args: { title: 'Model and its settings', done: true },
  render: (args) => (
    <BottomSheet {...args}>
      <BottomSheetOptions
        options={PERIOD_OPTIONS}
        value="week"
        onSelect={() => undefined}
      />
    </BottomSheet>
  ),
};
