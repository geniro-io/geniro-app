import type { Meta, StoryObj } from '@storybook/react-vite';

import { CopyCommand } from './copy-command';

const meta = {
  title: 'Components/CopyCommand',
  component: CopyCommand,
  args: { command: 'gh auth login' },
} satisfies Meta<typeof CopyCommand>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {};

export const Long: Story = {
  args: {
    command:
      'ssh -t -p 2222 you@server.example.com sudo systemctl start geniro',
  },
  decorators: [
    (Story) => (
      <div className="w-[320px]">
        <Story />
      </div>
    ),
  ],
};
