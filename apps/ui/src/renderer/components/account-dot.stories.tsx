import type { Meta, StoryObj } from '@storybook/react-vite';

import { AccountDot } from './account-dot';

const meta = {
  title: 'Components/AccountDot',
  component: AccountDot,
} satisfies Meta<typeof AccountDot>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Named: Story = { args: { color: 'green' } };
export const WithoutColour: Story = { args: { color: undefined } };
