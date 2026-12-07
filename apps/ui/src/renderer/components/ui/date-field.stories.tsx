import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';

import { ThemePair } from '../../__stories__/sheet';
import { DateField } from './date-field';

function DateFieldDemo({
  initial,
  min,
  max,
}: {
  initial: string;
  min?: string;
  max?: string;
}): React.JSX.Element {
  const [value, setValue] = useState(initial);
  return (
    <DateField
      value={value}
      onChange={setValue}
      min={min}
      max={max}
      aria-label="Date"
    />
  );
}

const meta = {
  title: 'Primitives/DateField',
  component: DateField,
  args: {
    value: '2026-03-18',
    onChange: () => {},
    'aria-label': 'Date',
  },
} satisfies Meta<typeof DateField>;

export default meta;
type Story = StoryObj<typeof meta>;

/** A day picked from the month grid, shown in the locale's own date form. */
export const Default: Story = {
  render: () => <DateFieldDemo initial="2026-03-18" />,
};

/** No day yet: the placeholder stands until one is picked. */
export const Empty: Story = {
  render: () => <DateFieldDemo initial="" />,
};

/** The days before the minimum stay in the grid, muted and not pickable. */
export const WithMin: Story = {
  render: () => <DateFieldDemo initial="2026-03-18" min="2026-03-10" />,
};

/** The days after the maximum stay in the grid, muted and not pickable. */
export const WithMax: Story = {
  render: () => <DateFieldDemo initial="2026-03-18" max="2026-03-25" />,
};

export const Disabled: Story = {
  args: { disabled: true },
};

/** The three states side by side, in both themes. */
export const Sheet: Story = {
  render: () => (
    <ThemePair>
      <div className="flex flex-col items-start gap-3">
        <DateField value="2026-03-18" onChange={() => {}} aria-label="Date" />
        <DateField value="" onChange={() => {}} aria-label="Date" />
        <DateField
          value="2026-03-18"
          onChange={() => {}}
          aria-label="Date"
          disabled
        />
      </div>
    </ThemePair>
  ),
};
