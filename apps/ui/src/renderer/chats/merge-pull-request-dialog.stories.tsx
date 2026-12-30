import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';

import type {
  PullRequestInfo,
  PullRequestMergeFacts,
  PullRequestMergeReading,
} from '../../shared/contracts';
import { createPreloadStub } from '../__fixtures__/preload-stub';
import { pullRequestResult } from '../__fixtures__/pull-request-follows';
import { MergePullRequestDialog } from './merge-pull-request-dialog';

const SHA = '4f21c9a0000000000000000000000000000000aa';
const NUMBER = 482;

const INFO: PullRequestInfo = {
  number: NUMBER,
  title: 'Fix the idempotency key in the retry worker',
  state: 'open',
  isDraft: false,
  headRefName: 'fix/idempotency-key',
  baseRefName: 'main',
  headRefOid: SHA,
  isCrossRepository: false,
  headRepositoryOwner: 'atlas',
  author: 'me',
  url: `https://github.com/atlas/atlas-web/pull/${NUMBER}`,
  updatedAt: '2026-12-01T10:00:00Z',
  added: 124,
  removed: 18,
  changedFiles: 3,
};

const FACTS: PullRequestMergeFacts = {
  account: null,
  headSha: SHA,
  title: INFO.title,
  head: 'fix/idempotency-key',
  base: 'main',
  checks: 'All 6 checks passed',
  optionalFailed: false,
  approvedBy: ['dana'],
  skipReview: false,
  methods: ['squash', 'merge', 'rebase'],
  method: 'squash',
  project: null,
};

const REVIEW_MISSING: PullRequestInfo['landing'] = {
  ...pullRequestResult().pullRequest!.landing!,
  review: 'required',
  maySkipReview: true,
};

const LONG =
  'Derive the idempotency key of every payment retry from the order it belongs to rather than from the attempt that made it';

/** The dialog over one reading; `refuses` is what the host says to the press. */
function Asked({
  reading,
  gitlab = false,
  working = false,
  skipReview = false,
  account,
  refuses,
}: {
  /** Null keeps it reading. */
  reading: PullRequestMergeReading | null;
  gitlab?: boolean;
  working?: boolean;
  /** The row offered Merge without review. */
  skipReview?: boolean;
  /** The account the row was read as. */
  account?: string;
  refuses?: string;
}): React.JSX.Element {
  useState(() => {
    window.geniro = createPreloadStub({
      readPullRequestMerge: () =>
        reading === null
          ? new Promise<never>(() => {})
          : Promise.resolve(reading),
    });
    return null;
  });
  const [url] = useState(() => ({
    owner: 'atlas',
    repo: 'atlas-web',
    number: NUMBER,
    ...(gitlab
      ? {
          url: `https://gitlab.com/atlas/atlas-web/-/merge_requests/${NUMBER}`,
          kind: 'gitlab' as const,
          host: 'gitlab.com',
          path: 'atlas/atlas-web',
        }
      : { url: INFO.url }),
  }));
  return (
    <div className="h-[420px]">
      <MergePullRequestDialog
        pullRequest={url}
        info={{
          ...INFO,
          ...(skipReview ? { landing: REVIEW_MISSING } : {}),
          ...(account === undefined ? {} : { account }),
        }}
        working={working}
        merge={() =>
          Promise.resolve(
            refuses === undefined
              ? { status: 'merged' }
              : { status: 'refused', reason: 'head-changed', text: refuses },
          )
        }
        onHeld={() => undefined}
        onClose={() => undefined}
      />
    </div>
  );
}

const meta = {
  title: 'Chats/MergePullRequestDialog',
  component: Asked,
  parameters: { layout: 'fullscreen' },
  args: { reading: FACTS },
} satisfies Meta<typeof Asked>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Ready: Story = {};

export const Reading: Story = { args: { reading: null } };

export const AsAChosenAccount: Story = {
  args: {
    account: 'alex-rivera',
    reading: { ...FACTS, account: 'alex-rivera' },
  },
};

export const WithoutReview: Story = {
  args: {
    skipReview: true,
    reading: { ...FACTS, approvedBy: [], skipReview: true },
  },
};

/** Press Merge to see the refusal; Check again reads the pull request and asks anew. */
export const Refused: Story = {
  args: {
    reading: FACTS,
    refuses: 'a new commit arrived on this branch, check it again',
  },
};

export const CannotMerge: Story = {
  args: {
    reading: { unavailable: 'Another rule on GitHub also blocks this merge.' },
  },
};

export const LongTextWhileTheAgentWorks: Story = {
  args: {
    working: true,
    reading: {
      ...FACTS,
      title: LONG,
      head: 'fix/derive-the-idempotency-key-from-the-order-not-the-attempt',
      base: 'release/2026-12-payments',
      optionalFailed: true,
      checks:
        '5 checks passed, 4 optional failed: Docs links, Visual snapshots, Bundle size and 1 more',
      approvedBy: ['dana', 'lee', 'sam'],
    },
  },
};

export const GitLab: Story = {
  args: {
    gitlab: true,
    reading: {
      ...FACTS,
      checks: 'The pipeline passed',
      methods: [],
      method: null,
      project: { method: 'merge', squash: false, mayTurnSquashOn: true },
    },
  },
};

export const GitLabSquashSet: Story = {
  args: {
    gitlab: true,
    reading: {
      ...FACTS,
      checks: 'The pipeline passed',
      approvedBy: [],
      methods: [],
      method: null,
      project: { method: 'rebase_merge', squash: true, mayTurnSquashOn: false },
    },
  },
};
