import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';

import { Button } from './button';
import { Dialog } from './dialog';

const PORTAL_NOTE =
  'Dialogs portal to the body, so they follow the catalog’s theme toolbar, not ThemePair.';

const REVOKE_TEXT =
  'The shared page is deleted where it was uploaded, and the link stops opening for everyone who has it. This cannot be undone.';

function DialogDemo(): React.JSX.Element {
  const [open, setOpen] = useState(true);
  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}>
        Show dialog
      </Button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title="Revoke this link?">
        <p className="text-[13px] leading-[1.5] text-muted-foreground">
          {REVOKE_TEXT}
        </p>
      </Dialog>
    </>
  );
}

const meta = {
  title: 'Primitives/Dialog',
  component: Dialog,
  args: {
    open: true,
    onClose: () => {},
    title: 'Revoke this link?',
    children: REVOKE_TEXT,
  },
  decorators: [(story) => <div className="h-[420px]">{story()}</div>],
} satisfies Meta<typeof Dialog>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {
  parameters: { docs: { description: { story: PORTAL_NOTE } } },
  render: () => <DialogDemo />,
};

/** A request of the dialog's own is on its way: the ✕ is dimmed like Cancel beside it, and Escape, the backdrop and the tab bar leave the window open until it answers. */
export const CloseHeld: Story = {
  parameters: { docs: { description: { story: PORTAL_NOTE } } },
  args: {
    closeHeld: true,
    title: 'Move stage',
    children: (
      <div className="flex items-center justify-end gap-[8px]">
        <Button variant="secondary" size="sm" disabled>
          Cancel
        </Button>
        <Button size="sm" busy>
          Move
        </Button>
      </div>
    ),
  },
};

/** A full-screen view with no card of the dialog's own, which draws its surfaces over the dimmed page. */
export const Bare: Story = {
  parameters: { docs: { description: { story: PORTAL_NOTE } } },
  args: {
    fullScreen: true,
    bare: true,
    title: 'Inbox',
    children: (
      <div className="m-auto rounded-dialog border border-border bg-card p-6 text-[13px]">
        The view's own surface
      </div>
    ),
  },
};

/** The sheet's question window: what happens, then the close control. */
export const Sheet: Story = {
  parameters: { docs: { description: { story: PORTAL_NOTE } } },
};
