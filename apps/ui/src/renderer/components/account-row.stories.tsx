import type { Meta, StoryObj } from '@storybook/react-vite';

import { AccountRow } from './account-row';
import { RowActionsMenu } from './row-actions-menu';
import { PaletteDot } from './ui/palette-dot';

const noop = (): void => {};

const name = (text: string): React.JSX.Element => (
  <span className="min-w-0 truncate text-[13px] font-medium max-sm:text-[15px]">
    {text}
  </span>
);

const meta = {
  title: 'Components/AccountRow',
  component: AccountRow,
  args: {
    slot: 'account-row',
    lead: <PaletteDot color="blue" size="sm" className="mx-[8px]" />,
    name: name('Work'),
    line: 'work@example.com',
    children: (
      <RowActionsMenu
        label="Actions for Work"
        items={[{ value: 'remove', label: 'Remove', tone: 'destructive' }]}
        onSelect={noop}
      />
    ),
  },
  decorators: [(story) => <div className="w-[420px] p-[12px]">{story()}</div>],
} satisfies Meta<typeof AccountRow>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const SignedOut: Story = {
  args: { line: <span className="text-attention">Signed out</span> },
};

export const NoSecondLine: Story = {
  args: { line: null },
};

export const LongName: Story = {
  args: {
    name: name('An account with a name far longer than the row can hold'),
  },
};
