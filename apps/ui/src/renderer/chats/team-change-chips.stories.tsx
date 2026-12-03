import type { Meta, StoryObj } from '@storybook/react-vite';
import { fn } from 'storybook/test';

import {
  BIG_TEAM_CHANGE,
  parsedLibraryOf,
} from './__fixtures__/member-team-proposals';
import { TeamChangeChips } from './team-change-chips';
import { phraseLibraryChanges } from './team-proposal-changes';

const CHANGES = phraseLibraryChanges(
  parsedLibraryOf(BIG_TEAM_CHANGE),
  (agent) => agent,
).list;

const meta = {
  title: 'Chats/TeamChangeChips',
  component: TeamChangeChips,
  args: {
    changes: CHANGES,
    onJump: fn(),
  },
  decorators: [(story) => <div className="w-[640px]">{story()}</div>],
} satisfies Meta<typeof TeamChangeChips>;

export default meta;
type Story = StoryObj<typeof meta>;

/** What a replacement changes: a shield marks the changes that make an agent run unasked. */
export const BigTeamChange: Story = {};

/** A replacement that changes nothing says so. */
export const Identical: Story = {
  args: { changes: [] },
};

export const Phone: Story = {
  decorators: [(story) => <div className="w-[390px]">{story()}</div>],
};
