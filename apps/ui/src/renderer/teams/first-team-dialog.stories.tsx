import type { Meta, StoryObj } from '@storybook/react-vite';

import { FirstTeamDialog } from './first-team-dialog';

const meta = {
  title: 'Teams/FirstTeamDialog',
  component: FirstTeamDialog,
  args: {
    brief: '',
    onStart: () => Promise.resolve(),
    onClose: () => undefined,
  },
} satisfies Meta<typeof FirstTeamDialog>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {};

/** The job typed in an earlier version's setup comes back in the field. */
export const WithABrief: Story = {
  args: { brief: 'Add a QA member that runs the tests before I look.' },
};
