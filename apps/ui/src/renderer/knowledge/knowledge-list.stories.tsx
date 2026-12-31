import type { Meta, StoryObj } from '@storybook/react-vite';

import { aKnowledgeHead } from '../__fixtures__/knowledge';
import { KnowledgeList, KnowledgeReadFailure } from './knowledge-list';
import { ALL_DOCUMENTS } from './use-knowledge';
import { DEFAULT_KNOWLEDGE_VIEW } from './use-knowledge-view';

const PLACES = [
  { key: 'project:p1', label: 'Atlas', kind: 'project', color: 'blue' },
  { key: 'global', label: 'Global', kind: 'global' },
] as const;

const meta: Meta<typeof KnowledgeList> = {
  title: 'Knowledge/KnowledgeList',
  component: KnowledgeList,
  decorators: [
    (story) => (
      <div className="h-[560px] w-[900px] overflow-y-auto">{story()}</div>
    ),
  ],
  args: {
    list: {
      documents: [
        aKnowledgeHead({
          id: 'a',
          title: 'Payments: gateway client rules',
          pending: 1,
        }),
        aKnowledgeHead({
          id: 'b',
          title: 'Release checklist',
          place: 'global',
        }),
        aKnowledgeHead({
          id: 'c',
          title: 'Atlas — How we name branches',
          approvedAt: null,
        }),
      ],
      waiting: [
        aKnowledgeHead({
          id: 'a',
          title: 'Payments: gateway client rules',
          pending: 1,
        }),
      ],
      meaningNote: null,
      error: null,
      readAt: null,
      partial: false,
      stale: false,
      reload: () => {},
    },
    narrowing: ALL_DOCUMENTS,
    onNarrow: () => {},
    view: DEFAULT_KNOWLEDGE_VIEW,
    query: '',
    places: PLACES,
    placesSettled: true,
    revealId: null,
    onRevealed: () => {},
    agentsOff: false,
    onOpen: () => {},
  },
};

export default meta;
type Story = StoryObj<typeof KnowledgeList>;

export const Rows: Story = {};

export const Searching: Story = { args: { query: 'gateway' } };

export const OnePlace: Story = {
  args: {
    narrowing: { ...ALL_DOCUMENTS, places: ['global'] },
    list: {
      documents: [
        aKnowledgeHead({
          id: 'b',
          title: 'Release checklist',
          place: 'global',
        }),
      ],
      waiting: [],
      meaningNote: null,
      error: null,
      readAt: null,
      partial: false,
      stale: false,
      reload: () => {},
    },
  },
};

const none = {
  documents: [],
  waiting: [],
  meaningNote: null,
  error: null,
  readAt: null,
  partial: false,
  stale: false,
  reload: () => {},
};

export const ByLastRead: Story = {
  args: {
    view: { grouping: 'read', ordering: 'changed', hidden: ['listed'] },
  },
};

export const NoDocuments: Story = { args: { list: none } };

export const ReadAgainFailed: Story = {
  render: (args) => (
    <>
      <KnowledgeReadFailure list={args.list} />
      <KnowledgeList {...args} />
    </>
  ),
  args: {
    list: {
      ...none,
      documents: [
        aKnowledgeHead({
          id: 'b',
          title: 'Release checklist',
          place: 'global',
        }),
      ],
      error: 'The service did not answer.',
      readAt: Date.now() - 4 * 60_000,
    },
  },
};

export const NothingFound: Story = { args: { list: none, query: 'gatewey' } };

export const NothingWaits: Story = {
  args: { list: none, narrowing: { ...ALL_DOCUMENTS, status: 'waiting' } },
};

export const Loading: Story = {
  args: { list: { ...none, documents: null } },
};
