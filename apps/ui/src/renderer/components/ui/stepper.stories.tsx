import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';

import { ThemePair } from '../../__stories__/sheet';
import { Stepper } from './stepper';

function StepperDemo(): React.JSX.Element {
  const [value, setValue] = useState(60);
  return (
    <Stepper
      value={value}
      min={5}
      max={240}
      step={5}
      unit="min"
      aria-label="Keep idle agents for"
      onChange={setValue}
    />
  );
}

const meta = {
  title: 'Primitives/Stepper',
  component: Stepper,
  args: {
    value: 60,
    min: 5,
    max: 240,
    step: 5,
    unit: 'min',
    'aria-label': 'Keep idle agents for',
    onChange: () => {},
  },
} satisfies Meta<typeof Stepper>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {
  render: () => <StepperDemo />,
};

/** The dense 24px step that sits in a 32px row, with its unit, in both themes. */
export const Compact: Story = {
  render: () => (
    <ThemePair>
      <Stepper
        value={60}
        min={5}
        max={240}
        step={5}
        unit="min"
        size="sm"
        aria-label="Keep idle agents for"
        onChange={() => {}}
      />
    </ThemePair>
  ),
};

/** The value 60 with its unit, in both themes. */
export const Sheet: Story = {
  render: () => (
    <ThemePair>
      <StepperDemo />
    </ThemePair>
  ),
};
