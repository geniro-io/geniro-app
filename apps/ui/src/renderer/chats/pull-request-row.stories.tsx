import type { Meta, StoryObj } from '@storybook/react-vite';

import type {
  PullRequestChecks,
  PullRequestInfo,
  PullRequestRefResult,
} from '../../shared/contracts';
import { PullRequestListRow } from './pull-request-row';

function pullRequestResult(
  number: number,
  title: string,
  pr: Partial<PullRequestInfo> & { checks?: PullRequestChecks | null },
): PullRequestRefResult {
  const url = `https://github.com/geniro-io/geniro-app/pull/${number}`;
  return {
    ref: { owner: 'geniro-io', repo: 'geniro-app', number, url },
    pullRequest: {
      number,
      title,
      state: 'open',
      isDraft: false,
      headRefName: `feat/pr-${number}`,
      isCrossRepository: false,
      headRepositoryOwner: 'geniro-io',
      author: 'sergey',
      url,
      updatedAt: '2026-11-30T10:00:00Z',
      added: 124,
      removed: 18,
      changedFiles: 3,
      ...pr,
    },
  };
}

const meta = {
  title: 'Chats/PullRequestList',
  component: PullRequestListRow,
  args: {
    result: pullRequestResult(482, 'Fix the idempotency key', {
      checks: 'passing',
    }),
    showRepo: false,
  },
  decorators: [
    (story) => (
      <div className="w-[384px] rounded-xl bg-popover p-1.5 shadow-panel-lg">
        {story()}
      </div>
    ),
  ],
} satisfies Meta<typeof PullRequestListRow>;

export default meta;
type Story = StoryObj<typeof meta>;

export const OpenWithChecksPassing: Story = {};

export const DraftWithChecksRunning: Story = {
  args: {
    result: pullRequestResult(483, 'Draft: retry budget', {
      isDraft: true,
      checks: 'running',
    }),
  },
};

export const MergedRow: Story = {
  args: {
    result: pullRequestResult(479, 'Refactor the crawler queue', {
      state: 'merged',
      checks: 'passing',
    }),
  },
};

export const ChecksFailing: Story = {
  args: {
    result: pullRequestResult(470, 'Retry the upload on a timeout', {
      checks: 'failing',
    }),
  },
};

export const ReferenceList: Story = {
  args: {
    result: pullRequestResult(482, 'Fix the idempotency key', {
      checks: 'passing',
    }),
  },
  render: () => (
    <div className="flex w-[380px] flex-col gap-0.5 rounded-xl bg-popover p-1.5 shadow-panel-lg">
      <PullRequestListRow
        result={pullRequestResult(482, 'Fix the idempotency key', {
          checks: 'passing',
        })}
        showRepo={false}
      />
      <PullRequestListRow
        result={pullRequestResult(483, 'Draft: retry budget', {
          isDraft: true,
          checks: 'running',
        })}
        showRepo={false}
      />
      <PullRequestListRow
        result={pullRequestResult(479, 'Refactor the crawler queue', {
          state: 'merged',
          checks: 'passing',
        })}
        showRepo={false}
      />
    </div>
  ),
};
