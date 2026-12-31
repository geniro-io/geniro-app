import type { Meta, StoryObj } from '@storybook/react-vite';

import { aKnowledgeHead } from '../__fixtures__/knowledge';
import { KnowledgeRow } from './knowledge-row';

const meta: Meta<typeof KnowledgeRow> = {
  title: 'Knowledge/KnowledgeRow',
  component: KnowledgeRow,
  decorators: [
    (story) => <div className="@container/knowledge w-[960px]">{story()}</div>,
  ],
  args: {
    document: aKnowledgeHead(),
    place: {
      key: 'project:p1',
      label: 'Atlas',
      kind: 'project',
      color: 'blue',
    },
    onOpen: () => {},
  },
};

export default meta;
type Story = StoryObj<typeof KnowledgeRow>;

export const Active: Story = {};

const proposal = {
  source: {
    actor: 'agent',
    runId: 'run-1',
    agentKind: 'claude',
    model: 'opus',
  },
  createdAt: '2026-11-03T10:00:00.000Z',
} as const;

export const ChangeWaiting: Story = {
  args: {
    document: aKnowledgeHead({ pending: 1, proposal }),
    proposal: true,
    placeName: 'Atlas',
  },
};

export const NewWaiting: Story = {
  args: {
    document: aKnowledgeHead({ status: 'proposed', rev: 0, proposal }),
    proposal: true,
    placeName: 'Atlas',
  },
};

export const EveryProperty: Story = { args: { hidden: [] } };

export const FoundBySearchOnly: Story = {
  args: {
    document: aKnowledgeHead({
      approvedAt: null,
      lastReadAt: '2026-11-02T10:00:00.000Z',
    }),
  },
};

export const Archived: Story = {
  args: { document: aKnowledgeHead({ status: 'archived' }) },
};

export const GlobalPlace: Story = {
  args: {
    document: aKnowledgeHead({ place: 'global' }),
    placeName: 'Global',
    place: { key: 'global', label: 'Global', kind: 'global' },
  },
};

export const SearchHighlight: Story = {
  args: { query: 'release version', placeName: 'Atlas' },
};

export const LongContent: Story = {
  args: {
    document: aKnowledgeHead({
      title:
        'Release checklist for the desktop app, the daemon and every package we publish from the monorepo',
      whenToRead:
        'Cutting a release, bumping a version, writing the changelog, checking that the update feed serves the new build on both chips, and rolling a bad build back when a user reports it.',
      bodyBytes: 248_000,
    }),
  },
};
