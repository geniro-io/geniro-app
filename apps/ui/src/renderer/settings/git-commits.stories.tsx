import type { Meta, StoryObj } from '@storybook/react-vite';

import { GitCommits } from './git-commits';

const meta = {
  title: 'Settings/GitCommits',
  component: GitCommits,
  args: { teamsApi: null },
  parameters: { layout: 'fullscreen' },
  decorators: [
    (story) => (
      <div className="mx-auto w-full max-w-[680px] max-sm:-mx-[8px] max-sm:w-auto">
        {story()}
      </div>
    ),
  ],
} satisfies Meta<typeof GitCommits>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Page: Story = {};
