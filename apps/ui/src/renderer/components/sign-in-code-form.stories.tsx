import type { Meta, StoryObj } from '@storybook/react-vite';

import { SignInCodeForm } from './sign-in-code-form';

const meta = {
  title: 'Components/SignInCodeForm',
  component: SignInCodeForm,
  args: { onSubmit: () => undefined },
} satisfies Meta<typeof SignInCodeForm>;

export default meta;
type Story = StoryObj<typeof meta>;

export const BesideTheBrowser: Story = {};

/** No browser finishes the sign-in without the code. */
export const TheOnlyWay: Story = { args: { onlyWay: true } };

export const Small: Story = { args: { small: true } };
