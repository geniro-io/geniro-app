import type { Meta, StoryObj } from '@storybook/react-vite';

import { PhoneWidth, ThemePair } from '../../__stories__/sheet';
import { Textarea } from './textarea';

const TWO_LINES =
  'Keep answers short and say what you verified.\nAsk before deleting anything.';

const meta = {
  title: 'Primitives/Textarea',
  component: Textarea,
  args: { 'aria-label': 'Instructions', defaultValue: TWO_LINES },
} satisfies Meta<typeof Textarea>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {};

export const Sheet: Story = {
  render: () => (
    <ThemePair>
      <div className="w-[300px]">
        <Textarea aria-label="Instructions" defaultValue={TWO_LINES} />
      </div>
    </ThemePair>
  ),
};

export const Phone: Story = {
  render: () => (
    <ThemePair>
      <PhoneWidth>
        <Textarea aria-label="Instructions" defaultValue={TWO_LINES} />
      </PhoneWidth>
    </ThemePair>
  ),
};
