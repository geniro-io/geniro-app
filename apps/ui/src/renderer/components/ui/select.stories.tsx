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
  open = false,
}: {
  disabled?: boolean;
  open?: boolean;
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

/** Closed, open on its list, and disabled, in both themes. */
export const Sheet: Story = {
  render: () => (
    <ThemePair>
      <div className="flex flex-col gap-3">
        <PeriodSelect />
        <PeriodSelect open />
        <PeriodSelect disabled />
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
