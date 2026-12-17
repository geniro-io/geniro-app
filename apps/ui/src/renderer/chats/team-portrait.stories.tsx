import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';

import {
  BIG_TEAM_CHANGE,
  BIG_TEAM_PROPOSAL,
  parsedLibraryOf,
} from './__fixtures__/member-team-proposals';
import { TeamPortrait } from './team-portrait';
import {
  NO_CHANGES,
  type PhrasedChanges,
  phraseLibraryChanges,
} from './team-proposal-changes';
import type { ParsedLibraryProposal } from './team-proposal-payload';

function Portrait({
  proposal,
  changes,
}: {
  proposal: ParsedLibraryProposal;
  changes: PhrasedChanges;
}): React.JSX.Element {
  const [allMembers, setAllMembers] = useState(false);
  const [allStages, setAllStages] = useState(false);
  return (
    <div className="w-[640px]">
      <TeamPortrait
        team={proposal.team}
        profiles={proposal.profiles}
        changes={changes}
        memoryKey={undefined}
        flashKey={null}
        allMembers={allMembers}
        setAllMembers={setAllMembers}
        allStages={allStages}
        setAllStages={setAllStages}
      />
    </div>
  );
}

const meta = {
  title: 'Chats/TeamPortrait',
  component: Portrait,
  args: {
    proposal: parsedLibraryOf(BIG_TEAM_PROPOSAL),
    changes: NO_CHANGES,
  },
} satisfies Meta<typeof Portrait>;

export default meta;
type Story = StoryObj<typeof meta>;

/** A team as a card draws it: eight members (six, then Show 2 more), nine stages, two blocks. */
export const BigTeam: Story = {};

/** The same portrait for a replacement: changed rows past the sixth stay in view, unchanged ones fold. */
export const BigTeamWithChanges: Story = {
  args: {
    proposal: parsedLibraryOf(BIG_TEAM_CHANGE),
    changes: phraseLibraryChanges(
      parsedLibraryOf(BIG_TEAM_CHANGE),
      (agent) => agent,
    ),
  },
};
