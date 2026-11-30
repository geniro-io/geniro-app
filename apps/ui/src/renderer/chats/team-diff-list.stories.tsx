import type { Meta, StoryObj } from '@storybook/react-vite';

import {
  RECORDED_REPLACE_PROPOSAL,
  REPLACE_TO_AUTO_PROPOSAL,
  STAGES_PROPOSAL,
} from './__fixtures__/member-team-proposals';
import { TeamDiffList } from './team-diff-list';
import {
  diffRows,
  isRunProposal,
  readTeamProposal,
} from './team-proposal-payload';

function rowsOf(input: unknown) {
  const proposal = readTeamProposal(input);
  if (proposal === null || isRunProposal(proposal)) {
    throw new Error('expected a library proposal');
  }
  return diffRows(proposal.diff!, proposal.team);
}

const meta = {
  title: 'Chats/TeamDiffList',
  component: TeamDiffList,
  args: { rows: rowsOf(REPLACE_TO_AUTO_PROPOSAL) },
  decorators: [(story) => <div className="w-[520px]">{story()}</div>],
} satisfies Meta<typeof TeamDiffList>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Two agents now run without asking: listed first, tinted and named. */
export const ToAuto: Story = {};

/** The recorded replacement: one agent goes back to asking. */
export const OneChange: Story = {
  args: { rows: rowsOf(RECORDED_REPLACE_PROPOSAL) },
};

/** A builder chat's stage change: one stage added, one rewired, one removed. */
export const Stages: Story = {
  args: { rows: rowsOf(STAGES_PROPOSAL) },
};

export const Identical: Story = { args: { rows: [] } };

/** A rewritten role: the two sides are quoted from where they differ, one under the other. */
export const LongText: Story = {
  args: {
    rows: [
      {
        key: 'changed:manager:role',
        marker: 'changed',
        scope: 'member',
        subject: 'manager',
        detail: {
          field: 'role',
          before:
            '…route it, keep it moving until it is DONE, and report the result. Never push to main; every change goes through a pull request the user reviews…',
          after:
            '…route it, keep it moving until it is DONE, and report the result. Before you report, save at most three verified notes to the team memory, then…',
        },
        entry: [],
        toAuto: false,
      },
    ],
  },
};

/** A new instruction block: what it says, whom it addresses, a long text drawn as its one side. */
export const AddedBlock: Story = {
  args: {
    rows: [
      {
        key: 'added-block:review-rules',
        marker: 'added',
        scope: 'block',
        subject: 'review-rules',
        detail: null,
        entry: [
          { field: 'title', value: 'Review rules' },
          {
            field: 'text',
            value:
              'Before a pull request goes to the user, read its whole diff.\nEvery finding names a file and line, and every fix is pushed before the acceptance question.',
          },
          { field: 'audience', value: '["reviewer"]' },
        ],
        toAuto: false,
      },
    ],
  },
};

/** The reference's three kinds of change: a tag for what happened, then the change in words. */
export const AddedChangedRemoved: Story = {
  args: {
    rows: [
      {
        key: 'added:reviewer',
        marker: 'added',
        scope: 'member',
        subject: 'reviewer',
        detail: null,
        entry: [],
        toAuto: false,
        label: 'Member Reviewer — reads every diff before a pull request',
      },
      {
        key: 'changed:build:responsible',
        marker: 'changed',
        scope: 'stage',
        subject: 'build',
        detail: null,
        entry: [],
        toAuto: false,
        label: 'Stage Build — responsible: Kenji → Kenji, Reviewer',
      },
      {
        key: 'removed:ask',
        marker: 'removed',
        scope: 'block',
        subject: 'ask',
        detail: null,
        entry: [],
        toAuto: false,
        label: 'Instruction block “Ask before every commit”',
      },
    ],
  },
};
