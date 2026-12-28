import type { Meta, StoryObj } from '@storybook/react-vite';

import { aKnowledgeHead } from '../__fixtures__/knowledge';
import { createLiveValue } from '../components/live-value';
import { KnowledgeFilter, KnowledgeList } from './knowledge-list';

const PLACES = [
  { key: 'project:p1', label: 'Atlas', kind: 'project', color: 'blue' },
  { key: 'global', label: 'Global', kind: 'global' },
] as const;

const meta: Meta<typeof KnowledgeList> = {
  title: 'Knowledge/KnowledgeList',
  component: KnowledgeList,
  decorators: [
    (story) => <div className="flex h-[560px] w-[300px]">{story()}</div>,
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
      stale: false,
      hasMore: false,
      loadMore: () => {},
      reload: () => {},
    },
    totals: {
      shown: { active: 3, waiting: 1, archived: 1 },
      everywhere: { active: 3, waiting: 1, archived: 1 },
      byPlace: new Map([
        ['project:p1', { active: 2, waiting: 1, archived: 1 }],
        ['global', { active: 1, waiting: 0, archived: 0 }],
      ]),
    },
    status: 'active',
    onStatus: () => {},
    query: '',
    search: createLiveValue(''),
    showSearch: true,
    filter: (
      <KnowledgeFilter
        status="active"
        onStatus={() => {}}
        place={null}
        places={PLACES}
        totals={null}
        onPlace={() => {}}
      />
    ),
    place: null,
    places: PLACES,
    placesSettled: true,
    onPlace: () => {},
    selectedId: 'b',
    revealId: null,
    onRevealed: () => {},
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

export const OnePlace: Story = {
  args: {
    place: 'global',
    totals: {
      shown: { active: 1, waiting: 0, archived: 0 },
      everywhere: { active: 3, waiting: 1, archived: 1 },
      byPlace: new Map([['global', { active: 1, waiting: 0, archived: 0 }]]),
    },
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
      stale: false,
      hasMore: false,
      loadMore: () => {},
      reload: () => {},
    },
  },
};

const none = {
  documents: [],
  waiting: [],
  meaningNote: null,
  error: null,
  stale: false,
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
