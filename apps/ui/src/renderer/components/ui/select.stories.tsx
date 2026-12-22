import type { Meta, StoryObj } from '@storybook/react-vite';
import { useEffect, useRef, useState } from 'react';

import { PhoneWidth, ThemePair } from '../../__stories__/sheet';
import { Select, type SelectGroup } from './select';

const PERIODS: SelectGroup[] = [
  {
    items: [
      { value: 'forever', label: 'Keep for ever' },
      { value: 'week', label: 'Delete after a week' },
      { value: 'month', label: 'Delete after 30 days' },
      { value: 'year', label: 'Delete after a year' },
    ],
  },
];

function PeriodSelect({
  disabled = false,
  invalid = false,
  open = false,
  side,
}: {
  disabled?: boolean;
  invalid?: boolean;
  open?: boolean;
  side?: 'top' | 'bottom';
}): React.JSX.Element {
  const [value, setValue] = useState<string | null>('forever');
  const wrapper = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    wrapper.current
      ?.querySelector<HTMLButtonElement>('[data-menu-trigger]')
      ?.click();
  }, [open]);

  return (
    <div ref={wrapper} className="w-36">
      <Select
        aria-label="Archived chats"
        groups={PERIODS}
        value={value}
        onValueChange={setValue}
        disabled={disabled}
        aria-invalid={invalid}
        side={side}
      />
    </div>
  );
}

const meta = {
  title: 'Primitives/Select',
  component: Select,
  args: { groups: PERIODS, value: 'forever', onValueChange: () => {} },
} satisfies Meta<typeof Select>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {
  render: () => <PeriodSelect />,
};

/**
 * Closed, open on its list, disabled, and refused, in a row as on the sheet; the open
 * list drops into the room kept below the row.
 */
export const Sheet: Story = {
  render: () => (
    <ThemePair>
      <div className="flex h-[190px] items-start gap-3">
        <PeriodSelect />
        <PeriodSelect open side="bottom" />
        <PeriodSelect disabled />
        <PeriodSelect invalid />
      </div>
    </ThemePair>
  ),
};

/**
 * Below 640px the trigger opens the `BottomSheetOptions` list (see the Bottom
 * sheet story) instead of this menu. The catalog's window is wider than that,
 * so the menu shows here.
 */
export const Phone: Story = {
  render: () => (
    <ThemePair>
      <PhoneWidth>
        <PeriodSelect />
      </PhoneWidth>
    </ThemePair>
  ),
};
