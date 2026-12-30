import type { Meta, StoryObj } from '@storybook/react-vite';

import { takenFolderText } from './fit-team';
import { FitTeamDialog } from './fit-team-dialog';

const meta = {
  title: 'Teams/FitTeamDialog',
  component: FitTeamDialog,
  args: {
    teamName: 'Plan, build, review',
    agentName: 'Claude',
    noteOf: (folder) =>
      folder.includes('taken')
        ? { text: takenFolderText('Dev Team'), blocked: true }
        : {
            text: 'It becomes a project that works with this team.',
            blocked: false,
          },
    onRead: () =>
      Promise.reject(
        new Error('This folder can’t be opened. Choose another one, or skip.'),
      ),
    onClose: () => undefined,
  },
} satisfies Meta<typeof FitTeamDialog>;

export default meta;
type Story = StoryObj<typeof meta>;

/** A folder holding "taken" belongs to another team's project; any other is refused on the press. */
export const Playground: Story = {};

/** Read the code never answers: press it to see it under way. */
export const Reading: Story = {
  args: { onRead: () => new Promise<void>(() => {}) },
};
