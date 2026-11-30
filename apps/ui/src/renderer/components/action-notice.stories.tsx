import type { Meta, StoryObj } from '@storybook/react-vite';
import { RotateCcw } from 'lucide-react';

import { ThemePair } from '../__stories__/sheet';
import { ActionNotice } from './action-notice';

/** Long enough that the notice stays for the screenshot; setTimeout tops out near 24.8 days. */
const STAYS_OPEN_MS = 2_000_000_000;

const meta = {
  title: 'Components/ActionNotice',
  component: ActionNotice,
  args: {
    icon: <RotateCcw />,
    title: '6 entries forgotten',
    detail: 'Memory · restorable under Forgotten',
    action: { label: 'Undo', onAction: () => {} },
    durationMs: STAYS_OPEN_MS,
    onDismiss: () => {},
  },
} satisfies Meta<typeof ActionNotice>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {};

/** The bottom-centre notice over the page, in both themes. */
export const Sheet: Story = {
  render: (args) => (
    <ThemePair>
      <div className="flex justify-center">
        <ActionNotice {...args} />
      </div>
    </ThemePair>
  ),
};
