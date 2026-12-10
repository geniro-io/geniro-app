import type { Meta, StoryObj } from '@storybook/react-vite';

import {
  STUB_PICTURE_DATA_URL,
  stubThreadContextReader,
} from '../__fixtures__/thread-context-reader';
import type { PublishedArtifact } from './published-artifact';
import { QuestionAttachments } from './question-attachments';
import type { QuestionAttachmentSet } from './question-attachments-payload';
import { ThreadContextReaderContext } from './thread-question-context';

const PAGE: PublishedArtifact = {
  artifactId: 'pr-673-acceptance',
  version: 2,
  title: 'PR #673 — acceptance',
  summary: 'The acceptance run, with the strip and the chart.',
  key: 'k'.repeat(64),
};

const PAGE_HTML = `data:text/html;charset=utf-8,${encodeURIComponent(
  '<!doctype html><body style="margin:0;padding:8px;font:14px system-ui;color:#222">The acceptance page the thread published.</body>',
)}`;

const ATTACHED: QuestionAttachmentSet = {
  attachments: [
    {
      kind: 'artifact',
      artifactId: PAGE.artifactId,
      title: PAGE.title,
      version: PAGE.version,
    },
  ],
};

function withPages(pages: PublishedArtifact[]) {
  return (story: () => React.JSX.Element): React.JSX.Element => (
    <ThreadContextReaderContext.Provider
      value={stubThreadContextReader(() => Promise.resolve([]), {
        artifactUrl: () => () => PAGE_HTML,
        loadImage: () => () => Promise.resolve(STUB_PICTURE_DATA_URL),
        artifacts: () => Promise.resolve(pages),
      })}>
      {story()}
    </ThreadContextReaderContext.Provider>
  );
}

const meta = {
  title: 'Chats/QuestionAttachments',
  component: QuestionAttachments,
  args: { threadRunId: 'thread-1', set: ATTACHED, variant: 'preview' },
  decorators: [
    (story) => <div className="w-[400px] bg-background p-4">{story()}</div>,
  ],
} satisfies Meta<typeof QuestionAttachments>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Preview: Story = {
  decorators: [withPages([PAGE])],
};

export const PreviewPageGone: Story = {
  decorators: [withPages([])],
};

const LONG_PAGE: PublishedArtifact = {
  artifactId: 'cache-plan',
  version: 12,
  title:
    'Plan for moving the session cache to Redis, with the rollout and the fallback when the primary is down',
  summary: null,
  key: 'l'.repeat(64),
};

const SEVERAL: QuestionAttachmentSet = {
  attachments: [
    ATTACHED.attachments[0]!,
    {
      kind: 'artifact',
      artifactId: LONG_PAGE.artifactId,
      title: LONG_PAGE.title,
      version: LONG_PAGE.version,
    },
    { kind: 'artifact', artifactId: 'removed', title: 'Old draft', version: 1 },
  ],
};

/** Inside a question card's ground, as the card draws them. */
function onCard(story: () => React.JSX.Element): React.JSX.Element {
  return <div className="rounded-card bg-card p-[12px]">{story()}</div>;
}

export const Compact: Story = {
  args: { variant: 'compact' },
  decorators: [onCard, withPages([PAGE])],
};

export const CompactSeveral: Story = {
  args: { variant: 'compact', set: SEVERAL },
  decorators: [onCard, withPages([PAGE, LONG_PAGE])],
};

export const CompactPhone: Story = {
  args: { variant: 'compact', set: SEVERAL },
  decorators: [
    onCard,
    withPages([PAGE, LONG_PAGE]),
    (story) => <div className="w-[300px]">{story()}</div>,
  ],
};

export const CompactLoading: Story = {
  args: { variant: 'compact', set: SEVERAL },
  decorators: [
    onCard,
    (story) => (
      <ThreadContextReaderContext.Provider
        value={stubThreadContextReader(() => Promise.resolve([]), {
          artifacts: () => new Promise(() => {}),
        })}>
        {story()}
      </ThreadContextReaderContext.Provider>
    ),
  ],
};

export const CompactPageGone: Story = {
  args: { variant: 'compact' },
  decorators: [onCard, withPages([])],
};
