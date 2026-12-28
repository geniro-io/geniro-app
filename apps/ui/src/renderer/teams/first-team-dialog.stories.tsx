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

/** Another way was picked in an earlier version's setup: it is marked, and Enter starts it. */
export const EarlierPick: Story = { args: { earlier: 'example' } };

/** The team was made and its chat did not open: the main press opens only the chat. */
export const ChatNotOpened: Story = {
  args: {
    brief: 'Add a QA member that runs the tests before I look.',
    teamMade: true,
  },
};

/** The job typed in an earlier version's setup comes back in the field. */
export const WithABrief: Story = {
  args: { brief: 'Add a QA member that runs the tests before I look.' },
};
