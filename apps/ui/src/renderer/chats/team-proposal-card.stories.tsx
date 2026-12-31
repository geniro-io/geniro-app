import type { Meta, StoryObj } from '@storybook/react-vite';
import { fn } from 'storybook/test';

import { AvatarPicturesProvider } from '../components/avatar-images';
import {
  BIG_TEAM_CHANGE,
  BIG_TEAM_PROPOSAL,
  MOVE_TO_PROJECT_PROPOSAL,
  NEW_PICTURED_PROPOSAL,
  OVERLAY_ONLY_PROPOSAL,
  OVERLAY_PARTLY_STATED_PROPOSAL,
  OVERLAY_VIEW_PROPOSAL,
  PICTURE_AND_PROFILE_PROPOSAL,
  PICTURE_PROPOSAL,
  RECORDED_NEW_PROPOSAL,
  RECORDED_REPLACE_PROPOSAL,
  REPLACE_TO_AUTO_PROPOSAL,
  REPLACE_WITH_OVERLAY_PROPOSAL,
  RUN_CHANGE_PROPOSAL,
  RUN_START_PROPOSAL,
  runStartOf,
  STAGES_PROPOSAL,
} from './__fixtures__/member-team-proposals';
import { ApprovalCard } from './approval-card';
import { ExpiryCauseContext } from './expired-note';
import { PROPOSE_TEAM, RUN_TEAM } from './geniro-tool';

/**
 * Drawn through `ApprovalCard`, the router every `approval_request` row goes
 * through, so the unparseable story shows the real fallback.
 */
const meta = {
  title: 'Chats/TeamProposalCard',
  component: ApprovalCard,
  args: {
    toolName: PROPOSE_TEAM,
    input: RECORDED_NEW_PROPOSAL,
    verdict: null,
    requestId: 'story',
    onRespond: fn(),
    onOpenTeam: fn(),
  },
  decorators: [(story) => <div className="w-[640px]">{story()}</div>],
} satisfies Meta<typeof ApprovalCard>;

export default meta;
type Story = StoryObj<typeof meta>;

/** A recorded new team: one agent runs without asking. */
export const PendingNew: Story = {};

/** A replacement that switches two agents to running unasked. */
export const PendingReplaceWithAuto: Story = {
  args: { input: REPLACE_TO_AUTO_PROPOSAL },
};

/** A builder chat's stage change: the walk it proposes and each stage it touches. */
export const PendingStages: Story = {
  args: { input: STAGES_PROPOSAL },
};

/** A replacement that also changes one project's overlay of the team. */
export const PendingReplaceWithOverlay: Story = {
  args: { input: REPLACE_WITH_OVERLAY_PROPOSAL },
};

/** Only the project's overlay changes; the shared team section is left out. */
export const PendingOverlayOnly: Story = {
  args: { input: OVERLAY_ONLY_PROPOSAL },
};

/** The same, with the change stated by block and agent. */
export const PendingOverlayStated: Story = {
  args: { input: OVERLAY_VIEW_PROPOSAL },
};

/** Text moves from the team into a project's instructions, written by the same Approve. */
export const PendingMoveToProject: Story = {
  args: { input: MOVE_TO_PROJECT_PROPOSAL },
};

const PORTRAIT =
  'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="96" height="64"><rect width="96" height="64" fill="teal"/><circle cx="48" cy="28" r="14" fill="wheat"/><rect x="26" y="46" width="44" height="18" rx="9" fill="navy"/></svg>';

const withPortrait: Story['decorators'] = [
  (story) => (
    <AvatarPicturesProvider
      load={async () => PORTRAIT}
      uploadCrop={async () => undefined}>
      {story()}
    </AvatarPicturesProvider>
  ),
];

/** A member's emoji replaced by a picture the agent sent as a file. */
export const PendingPicture: Story = {
  args: { input: PICTURE_PROPOSAL },
  decorators: withPortrait,
};

/** A new team, one member with a picture. */
export const PendingNewWithPicture: Story = {
  args: { input: NEW_PICTURED_PROPOSAL },
  decorators: withPortrait,
};

/** One change gives a member both a picture and a CLI profile. */
export const PendingPictureAndProfile: Story = {
  args: { input: PICTURE_AND_PROFILE_PROPOSAL },
  decorators: withPortrait,
};

export const SettledSaved: Story = {
  args: {
    verdict: true,
    outcome: { kind: 'saved', slug: 'review-pair' },
  },
};

/** The recorded replacement, declined with a note. */
export const Declined: Story = {
  args: {
    input: RECORDED_REPLACE_PROPOSAL,
    verdict: false,
    answer: 'Keep the reviewer on auto for now.',
  },
};

export const NotSaved: Story = {
  args: {
    input: REPLACE_TO_AUTO_PROPOSAL,
    verdict: true,
    outcome: { kind: 'not-saved', cause: 'changed' },
  },
};

/** A payload this build cannot read falls back to the permission body. */
export const Unparseable: Story = {
  args: { input: { mode: 'replace', slug: 'review-pair', team: 'oops' } },
};

/** The user asked for two agents in a chat that asks first. */
export const PendingRunStart: Story = {
  args: { toolName: RUN_TEAM, input: RUN_START_PROPOSAL },
};

/** The chat's own suggestion: why, and Not now in place of Decline. */
export const PendingRunStartSuggested: Story = {
  args: {
    toolName: RUN_TEAM,
    input: runStartOf({ asked: false, count: 2 }),
  },
};

/** Twelve agents with long names, one on another account, out of plan mode. */
export const PendingRunStartMany: Story = {
  args: {
    toolName: RUN_TEAM,
    input: runStartOf({ asked: true, count: 12, leavesPlan: true }),
  },
};

/** A run_team change card: one agent joins, one leaves, one changes. */
export const PendingRunChange: Story = {
  args: { toolName: RUN_TEAM, input: RUN_CHANGE_PROPOSAL },
};

export const RunStarted: Story = {
  args: {
    toolName: RUN_TEAM,
    input: RUN_START_PROPOSAL,
    verdict: true,
    outcome: { kind: 'started' },
  },
};

/** A suggestion the user typed on past. */
export const RunStartPassedBy: Story = {
  args: {
    toolName: RUN_TEAM,
    input: runStartOf({ asked: false, count: 2 }),
    expired: true,
  },
  decorators: [
    (story) => (
      <ExpiryCauseContext value="moved-on">{story()}</ExpiryCauseContext>
    ),
  ],
};

export const RunNotStarted: Story = {
  args: {
    toolName: RUN_TEAM,
    input: RUN_START_PROPOSAL,
    verdict: true,
    outcome: {
      kind: 'not-started',
      causes: ['a turn is still running', 'two agents are named Coder'],
    },
  },
};

export const RunChangeApplied: Story = {
  args: {
    toolName: RUN_TEAM,
    input: RUN_CHANGE_PROPOSAL,
    verdict: true,
    outcome: { kind: 'changed' },
  },
};

export const RunChangeNotApplied: Story = {
  args: {
    toolName: RUN_TEAM,
    input: RUN_CHANGE_PROPOSAL,
    verdict: true,
    outcome: {
      kind: 'not-changed',
      reason: 'the running team changed after this was proposed',
    },
  },
};

/** A new team of eight agents, nine stages with a fork that re-joins, and blocks for everyone and for two. */
export const BigTeam: Story = {
  args: { input: BIG_TEAM_PROPOSAL },
};

/** A replacement of the eight-agent team: changes past the sixth row, one removed, a reordered stage list. */
export const BigTeamChange: Story = {
  args: { input: BIG_TEAM_CHANGE },
};

export const PhoneNew: Story = {
  args: { input: BIG_TEAM_PROPOSAL },
  decorators: [(story) => <div className="w-[390px]">{story()}</div>],
};

export const PhoneChange: Story = {
  args: { input: BIG_TEAM_CHANGE },
  decorators: [(story) => <div className="w-[390px]">{story()}</div>],
};

/** A project team's change, one part of it only in the file's exact diff. */
export const PhoneOverlayPartlyStated: Story = {
  args: { input: OVERLAY_PARTLY_STATED_PROPOSAL },
  decorators: [(story) => <div className="w-[358px]">{story()}</div>],
};

export const PhoneRunStart: Story = {
  args: { toolName: RUN_TEAM, input: RUN_START_PROPOSAL },
  decorators: [(story) => <div className="w-[390px]">{story()}</div>],
};
