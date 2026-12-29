import type { Meta, StoryObj } from '@storybook/react-vite';

import { PhoneWidth, ThemePair } from '../__stories__/sheet';
import { NumberedStep, NumberedSteps } from './numbered-steps';
import { Button } from './ui/button';

const STEPS = (
  <NumberedSteps>
    <NumberedStep
      number={1}
      action={
        <Button type="button" variant="secondary" size="sm">
          Open
        </Button>
      }>
      <span>Open the page and press Create</span>
      <span className="text-muted-foreground">Everything is filled in.</span>
    </NumberedStep>
    <NumberedStep number={2}>
      <span>Come back here</span>
    </NumberedStep>
  </NumberedSteps>
);

const meta = {
  title: 'Components/NumberedSteps',
  component: NumberedSteps,
  args: { children: null },
} satisfies Meta<typeof NumberedSteps>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = { render: () => STEPS };

/** Both themes. */
export const Sheet: Story = { render: () => <ThemePair>{STEPS}</ThemePair> };

export const Phone: Story = {
  render: () => (
    <ThemePair>
      <PhoneWidth>{STEPS}</PhoneWidth>
    </ThemePair>
  ),
};
