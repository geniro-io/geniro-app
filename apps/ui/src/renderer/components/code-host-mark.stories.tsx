import type { Meta, StoryObj } from '@storybook/react-vite';

import { CodeHostMark } from './code-host-mark';

const meta = {
  title: 'Components/CodeHostMark',
  component: CodeHostMark,
  args: { host: 'github' },
} satisfies Meta<typeof CodeHostMark>;

export default meta;
type Story = StoryObj<typeof meta>;

export const GitHub: Story = {};

export const GitLab: Story = { args: { host: 'gitlab' } };
