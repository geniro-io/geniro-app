import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';

import { ThemePair } from '../../__stories__/sheet';
import { TimeField } from './time-field';

function TimeFieldDemo({ initial }: { initial: string }): React.JSX.Element {
  const [value, setValue] = useState(initial);
  return <TimeField value={value} onChange={setValue} aria-label="Time" />;
}

const meta = {
  title: 'Primitives/TimeField',
  component: TimeField,
  args: {
    value: '09:00',
    onChange: () => {},
    'aria-label': 'Time',
  },
} satisfies Meta<typeof TimeField>;

export default meta;
type Story = StoryObj<typeof meta>;

/** A time of day, picked from the hour and minute columns. */
export const Default: Story = {
  render: () => <TimeFieldDemo initial="09:00" />,
};

/** An afternoon time: its hour and minute open centred in the same row. */
export const Afternoon: Story = {
  render: () => <TimeFieldDemo initial="18:30" />,
};

/** No time yet: the placeholder stands until one is picked. */
export const Empty: Story = {
  render: () => <TimeFieldDemo initial="" />,
};

export const Disabled: Story = {
  args: { disabled: true },
};

/** The three states side by side, in both themes. */
export const Sheet: Story = {
  render: () => (
    <ThemePair>
      <div className="flex flex-col items-start gap-3">
        <TimeField value="09:30" onChange={() => {}} aria-label="Time" />
        <TimeField value="" onChange={() => {}} aria-label="Time" />
        <TimeField
          value="09:30"
          onChange={() => {}}
          aria-label="Time"
          disabled
        />
      </div>
    </ThemePair>
  ),
};
