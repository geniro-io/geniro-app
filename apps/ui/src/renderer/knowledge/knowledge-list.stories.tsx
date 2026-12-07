import type { Meta, StoryObj } from '@storybook/react-vite';

import { aKnowledgeHead } from '../__fixtures__/knowledge';
import { createLiveValue } from '../components/live-value';
import { KnowledgeList } from './knowledge-list';

const PLACES = [
  { key: 'project:p1', label: 'Atlas', kind: 'project', color: 'blue' },
  { key: 'global', label: 'Global', kind: 'global' },
] as const;

const meta: Meta<typeof KnowledgeList> = {
  title: 'Knowledge/KnowledgeList',
  component: KnowledgeList,
  decorators: [
    (story) => <div className="flex h-[560px] w-[332px]">{story()}</div>,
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
          title: 'How we name branches',
          approvedAt: null,
        }),
      ],
      meaningNote: null,
      error: null,
      hasMore: false,
      loadMore: () => {},
      reload: () => {},
    },
    totals: {
      all: 3,
      waiting: 1,
      archived: 1,
      overall: 3,
      holding: new Set(['project:p1', 'global']),
    },
    status: 'active',
    onStatus: () => {},
    query: '',
    search: createLiveValue(''),
    showSearch: true,
    place: null,
    places: PLACES,
    holding: new Set(['project:p1', 'global']),
    onPlace: () => {},
    selectedId: 'b',
    agentsOff: false,
    newDisabled: false,
    onOpen: () => {},
    onNew: () => {},
  },
};

export default meta;
type Story = StoryObj<typeof KnowledgeList>;

export const Rows: Story = {};

export const Searching: Story = { args: { query: 'gateway' } };

const none = {
  documents: [],
  meaningNote: null,
  error: null,
  hasMore: false,
  loadMore: () => {},
  reload: () => {},
};

export const NoDocuments: Story = { args: { list: none } };

export const NothingFound: Story = { args: { list: none, query: 'gatewey' } };

export const NothingWaits: Story = {
  args: { list: none, status: 'waiting' },
};

export const Loading: Story = {
  args: { list: { ...none, documents: null } },
};
