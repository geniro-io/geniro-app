import type { Meta, StoryObj } from '@storybook/react-vite';

import { PhoneWidth, ThemePair } from '../../__stories__/sheet';
import { FieldError, Input } from './input';

const meta = {
  title: 'Primitives/Input',
  component: Input,
  args: { placeholder: 'Name', 'aria-label': 'Name' },
  argTypes: {
    type: {
      control: 'select',
      options: ['text', 'number', 'password', 'email', 'search', 'url'],
    },
  },
} satisfies Meta<typeof Input>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {};

/**
 * Empty, filled, focused and in error, each followed by the error line the
 * field reserves. The focus ring is drawn by `data-preview="focus"`.
 */
export const Sheet: Story = {
  render: () => (
    <ThemePair>
      <div className="flex w-[300px] flex-col">
        <Input aria-label="Name" placeholder="Name" />
        <Input
          aria-label="Branch"
          defaultValue="Review the branch"
          className="mt-2"
        />
        <Input
          aria-label="Branch, focused"
          defaultValue="Review the branch"
          data-preview="focus"
          className="mt-2"
        />
        <Input
          aria-label="Days"
          defaultValue="0"
          aria-invalid
          className="mt-2"
        />
        <FieldError>Whole days, from 1 to 3650.</FieldError>
      </div>
    </ThemePair>
  ),
};

export const Phone: Story = {
  render: () => (
    <ThemePair>
      <PhoneWidth>
        <Input aria-label="Name" placeholder="Name" />
      </PhoneWidth>
    </ThemePair>
  ),
};
