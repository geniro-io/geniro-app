import type { Meta, StoryObj } from '@storybook/react-vite';

import {
  PullRequestMergedRow,
  PullRequestNewsRow,
} from './pull-request-news-row';

const TEXT = `Geniro checked pull request #482 after all its checks finished (commit 4f21c9a).

Failed checks:
<checks-7f3a>
- Unit tests (required) https://github.com/atlas/atlas-web/actions/runs/1402
</checks-7f3a>

Find the cause, fix it and push to the same branch. Do not merge.
If 4f21c9a is not in your branch, someone else pushed it: fetch it and build on it, never overwrite it.
This is try 1 of 3. After the third Geniro calls the user.`;

const NUMBER = 482;

const NEWS = {
  delivery: 'd1',
  label: `#${NUMBER}`,
  url: 'https://github.com/atlas/atlas-web/pull/482',
  failed: ['Unit tests'],
  conflict: false,
  passed: false,
  try: 1,
  maxTries: 3,
  text: TEXT,
};

const PASSED_TEXT = `Geniro checked pull request #482 after all its checks finished (commit 4f21c9a).

None failed: 12 passed, 3 skipped.

This is about the checks of that commit alone. It does not say the pull request can be merged: conflicts, reviews and the rules of the project are separate. Do not merge because of this message.
Go on with what waited for the checks. If nothing did, there is nothing to do.`;

const meta = {
  title: 'Chats/PullRequestNewsRow',
  component: PullRequestNewsRow,
  args: { news: [NEWS], time: '15:41', memoryKey: 'story' },
  decorators: [(story) => <div className="max-w-[640px]">{story()}</div>],
} satisfies Meta<typeof PullRequestNewsRow>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Folded: Story = {};

export const Passed: Story = {
  args: {
    news: [
      {
        ...NEWS,
        failed: [],
        passed: true,
        try: 0,
        maxTries: null,
        text: PASSED_TEXT,
      },
    ],
  },
};

export const SeveralAtOnce: Story = {
  args: {
    news: [
      NEWS,
      {
        ...NEWS,
        delivery: 'd2',
        label: '!91',
        url: 'https://gitlab.com/atlas/api/-/merge_requests/91',
        failed: [
          'lint',
          'unit-tests',
          'integration-tests',
          'e2e: checkout flow on a slow network',
          'build',
        ],
        conflict: true,
        try: 3,
      },
      { ...NEWS, delivery: 'd3', label: '#90', failed: [], conflict: true },
    ],
  },
};

export const Merged: Story = {
  render: () => (
    <div className="flex flex-col gap-2">
      <PullRequestMergedRow
        merged={{
          label: `#${NUMBER}`,
          how: 'squashed',
          base: 'main',
          skippedReview: false,
        }}
        time="16:02"
      />
      <PullRequestMergedRow
        merged={{
          label: '!91',
          how: 'merged',
          base: 'release/2026-12-a-rather-long-branch-name-nobody-shortened',
          skippedReview: true,
        }}
        time="16:04"
      />
    </div>
  ),
};
