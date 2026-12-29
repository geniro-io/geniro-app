import type { Meta, StoryObj } from '@storybook/react-vite';
import { fn } from 'storybook/test';

import { scheduleProposalInput } from '../__fixtures__/open-requests';
import { ScheduleProposalCard } from './schedule-proposal-card';
import type { ScheduleProposal } from './schedule-proposal-payload';

const UPDATE = scheduleProposalInput('update', {
  prompt: '/geniro:actions run ci-daily-update',
});

const PROMPT_CHANGE: ScheduleProposal = {
  ...UPDATE,
  proposed: {
    ...UPDATE.proposed,
    prompt: 'Read the knowledge document “Daily update” and follow it.',
  },
};

const LONG: ScheduleProposal = scheduleProposalInput('delete', {
  name: 'Weekly project updates for every repository of the Geniro organisation, Mondays',
  prompt: Array.from(
    { length: 14 },
    (_, index) =>
      `${index + 1}. Read the pull requests merged since the last update and note what a user would notice.`,
  ).join('\n'),
});

const meta = {
  title: 'Chats/ScheduleProposalCard',
  component: ScheduleProposalCard,
  args: {
    proposal: PROMPT_CHANGE,
    verdict: null,
    answer: null,
    outcome: null,
    expired: false,
    onRespond: fn(),
    onEdit: fn(),
  },
  decorators: [
    (story) => <div className="w-full max-w-[720px] p-4">{story()}</div>,
  ],
} satisfies Meta<typeof ScheduleProposalCard>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Update: Story = {};

export const Create: Story = {
  args: { proposal: scheduleProposalInput('create') },
};

export const Delete: Story = {
  args: { proposal: scheduleProposalInput('delete') },
};

export const RunNow: Story = {
  args: { proposal: scheduleProposalInput('run_now') },
};

export const RunNowPaused: Story = {
  args: { proposal: scheduleProposalInput('run_now', { enabled: false }) },
};

export const LongDelete: Story = { args: { proposal: LONG } };

export const Deleted: Story = {
  args: { proposal: scheduleProposalInput('delete'), verdict: true },
};

export const Kept: Story = {
  args: { proposal: scheduleProposalInput('delete'), verdict: false },
};

export const RunRequested: Story = {
  args: { proposal: scheduleProposalInput('run_now'), verdict: true },
};

export const RunNotStarted: Story = {
  args: {
    proposal: scheduleProposalInput('run_now'),
    verdict: true,
    answer: 'the previous run of this schedule is still working',
    outcome: { kind: 'not-saved', cause: 'write-failed' },
  },
};

export const Expired: Story = {
  args: { proposal: scheduleProposalInput('delete'), expired: true },
};

export const PhoneDelete: Story = {
  args: { proposal: LONG },
  decorators: [(story) => <div className="w-[390px]">{story()}</div>],
};
