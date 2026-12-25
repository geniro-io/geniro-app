import type { Meta, StoryObj } from '@storybook/react-vite';

import {
  aKnowledgeDocument,
  aKnowledgeRevision,
} from '../__fixtures__/knowledge';
import type { DaemonApis } from '../daemon-api';
import {
  KnowledgeDocumentLoading,
  KnowledgeDocumentView,
} from './knowledge-document-view';

const applied = (rev: number) =>
  aKnowledgeRevision({
    id: `r${rev}`,
    status: 'applied',
    rev,
    decidedAt: '2026-11-03T10:00:00.000Z',
  });

const apis = {
  knowledge: {
    readKnowledgeRevision: async ({ revisionId }: { revisionId: string }) =>
      applied(Number(revisionId.slice(1))),
  },
} as unknown as DaemonApis;

const meta: Meta<typeof KnowledgeDocumentView> = {
  title: 'Knowledge/KnowledgeDocumentView',
  component: KnowledgeDocumentView,
  decorators: [
    (story) => (
      <div className="flex max-w-[860px] flex-col gap-[14px] p-[24px]">
        {story()}
      </div>
    ),
  ],
  args: {
    apis,
    document: aKnowledgeDocument({
      lastReadAt: '2026-11-02T11:00:00.000Z',
      rev: 2,
    }),
    placeName: 'Atlas',
    revisions: [applied(2), applied(1)].map(({ document: _, ...head }) => head),
    revision: null,
    threadTitle: null,
    tab: 'document',
    phone: false,
    listed: true,
    onTab: () => {},
    onListed: () => {},
    onRestore: () => {},
    onApprove: async () => {},
    onReject: async () => {},
    onRestoreRevision: async () => {},
  },
};

export default meta;
type Story = StoryObj<typeof KnowledgeDocumentView>;

export const Read: Story = {};

export const NotListed: Story = {
  args: { document: aKnowledgeDocument({ approvedAt: null }), listed: false },
};

export const PartNotShown: Story = {
  args: {
    document: aKnowledgeDocument({
      body: '# Gateway\n\nRetry on `429` only.\n\n[spec]: https://pay.example.test/spec',
    }),
  },
};

export const Archived: Story = {
  args: { document: aKnowledgeDocument({ status: 'archived' }) },
};

export const History: Story = { args: { tab: 'history' } };

export const ReviewChange: Story = {
  args: {
    document: aKnowledgeDocument({ pending: 1 }),
    revision: aKnowledgeRevision(),
    threadTitle: 'Refund flow fix',
    tab: 'change',
  },
};

export const ArchivedHistory: Story = {
  args: {
    document: aKnowledgeDocument({ status: 'archived', rev: 3 }),
    tab: 'history',
  },
};

export const ArchivedChange: Story = {
  args: {
    document: aKnowledgeDocument({ status: 'archived', pending: 1 }),
    revision: aKnowledgeRevision(),
    tab: 'change',
  },
};

export const Loading: Story = {
  render: () => <KnowledgeDocumentLoading phone={false} onBack={() => {}} />,
};

export const ReviewNewDocument: Story = {
  args: {
    document: aKnowledgeDocument({ status: 'proposed', rev: 0 }),
    revision: aKnowledgeRevision({ baseRev: 0, diff: '' }),
    threadTitle: 'Flaky e2e on Safari',
    tab: 'change',
  },
};

export const ReviewStale: Story = {
  args: {
    document: aKnowledgeDocument({ pending: 1 }),
    revision: aKnowledgeRevision({ stale: true }),
    tab: 'change',
  },
};
