import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';

import { ConfirmDialog } from './confirm-dialog';
import { Button } from './ui/button';

const PORTAL_NOTE =
  'Dialogs portal to the body, so they follow the catalog’s theme toolbar, not ThemePair.';

const REVOKE_TEXT =
  'The shared page is deleted where it was uploaded, and the link stops opening for everyone who has it. This cannot be undone.';

function ConfirmDemo(): React.JSX.Element {
  const [open, setOpen] = useState(true);
  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}>
        Show confirm
      </Button>
      <ConfirmDialog
        open={open}
        title="Revoke this link?"
        confirmLabel="Revoke"
        busyLabel="Revoking…"
        onCancel={() => setOpen(false)}
        onConfirm={() => setOpen(false)}>
        {REVOKE_TEXT}
      </ConfirmDialog>
    </>
  );
}

const meta = {
  title: 'Components/ConfirmDialog',
  component: ConfirmDialog,
  args: {
    open: true,
    title: 'Revoke this link?',
    confirmLabel: 'Revoke',
    busyLabel: 'Revoking…',
    onCancel: () => {},
    onConfirm: () => {},
    children: REVOKE_TEXT,
  },
  decorators: [(story) => <div className="h-[420px]">{story()}</div>],
} satisfies Meta<typeof ConfirmDialog>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {
  parameters: { docs: { description: { story: PORTAL_NOTE } } },
  render: () => <ConfirmDemo />,
};

/** A note at the footer's left, beside the buttons, for what cannot be undone. */
export const WithNote: Story = {
  parameters: { docs: { description: { story: PORTAL_NOTE } } },
  args: { note: 'Can’t be undone', className: 'max-w-[440px]' },
};

/** Once the action is over the dialog only shows its outcome: no buttons. */
export const Finished: Story = {
  parameters: { docs: { description: { story: PORTAL_NOTE } } },
  args: { title: 'Link revoked', busy: true, actions: false },
};

/** The destructive question: crimson Revoke at the right, Cancel beside it. */
export const Revoke: Story = {
  parameters: { docs: { description: { story: PORTAL_NOTE } } },
};

/** A confirm that destroys nothing takes the default button, not the crimson one. */
export const DefaultConfirm: Story = {
  parameters: { docs: { description: { story: PORTAL_NOTE } } },
  args: {
    title: 'Archive this chat?',
    confirmLabel: 'Archive',
    busyLabel: 'Archiving…',
    confirmVariant: 'default',
    children:
      'The chat leaves the list and moves to Archived. Nothing is deleted.',
  },
};

/** A safer way to go stands at the footer's left, apart from Cancel and the confirm. */
export const WithAlternative: Story = {
  parameters: { docs: { description: { story: PORTAL_NOTE } } },
  args: {
    title: 'Delete “Release checklist”?',
    confirmLabel: 'Delete',
    busyLabel: 'Deleting…',
    alternative: {
      label: 'Archive instead',
      busyLabel: 'Archiving…',
      busy: false,
      onPress: () => {},
    },
    children: 'Its text and all 3 versions go for good. This cannot be undone.',
  },
};

/** While the action runs both buttons lock and the confirm reads its busy label. */
export const Busy: Story = {
  parameters: { docs: { description: { story: PORTAL_NOTE } } },
  args: { busy: true },
};
