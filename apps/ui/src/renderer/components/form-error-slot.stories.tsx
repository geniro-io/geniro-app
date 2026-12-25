import type { Meta, StoryObj } from '@storybook/react-vite';

import { FormErrorSlot } from './form-error-slot';

const meta = {
  title: 'Components/FormErrorSlot',
  component: FormErrorSlot,
  args: { children: 'Atlas already uses that folder' },
  decorators: [
    (story) => (
      <div className="w-[312px] border-b border-border">{story()}</div>
    ),
  ],
} satisfies Meta<typeof FormErrorSlot>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {};

export const Empty: Story = { args: { children: null } };

export const LongMessage: Story = {
  args: {
    children:
      'task folder does not exist: /Users/dev/work/clients/acme/storefront/packages/checkout-and-payments/service',
  },
};
