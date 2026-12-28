import type { Meta, StoryObj } from '@storybook/react-vite';

import { aKnowledgeDocument } from '../__fixtures__/knowledge';
import { ListPager } from '../components/list-pager';
import { Tag } from '../components/ui/tag';
import {
  KnowledgeDocActions,
  KnowledgeDocHead,
  KnowledgeEditHead,
  KnowledgePageHead,
} from './knowledge-doc-head';

const meta: Meta<typeof KnowledgeDocHead> = {
  title: 'Knowledge/KnowledgeDocHead',
  component: KnowledgeDocHead,
  args: {
    document: aKnowledgeDocument(),
    nameOf: () => 'Global',
    changedAt: '2026-11-03T10:00:00.000Z',
    versions: 7,
    waitingKind: null,
    part: 'document',
    asSource: false,
    onBack: () => {},
    onEdit: () => {},
    onRestore: () => {},
    onExport: () => {},
    onArchive: () => {},
    onVersions: () => {},
    onCopyName: () => {},
    onAsSource: () => {},
    onArchiveInstead: async () => null,
    onDelete: async () => null,
  },
  decorators: [(story) => <div className="w-[390px]">{story()}</div>],
};

export default meta;
type Story = StoryObj<typeof KnowledgeDocHead>;

export const Phone: Story = {};

export const PhoneChangeWaiting: Story = { args: { waitingKind: 'change' } };

export const PhoneArchived: Story = {
  args: { document: aKnowledgeDocument({ status: 'archived' }) },
};

const actions = (status: 'active' | 'archived'): React.JSX.Element => (
  <>
    <ListPager
      what="document"
      place={{
        label: 'Knowledge',
        index: 1,
        total: 6,
        onPrevious: () => {},
        onNext: () => {},
      }}
    />
    <KnowledgeDocActions
      document={aKnowledgeDocument({ status })}
      changedAt="2026-11-03T10:00:00.000Z"
      versions={7}
      waitingKind={null}
      part="document"
      asSource={false}
      onEdit={() => {}}
      onRestore={() => {}}
      onExport={() => {}}
      onArchive={() => {}}
      onVersions={() => {}}
      onCopyName={() => {}}
      onAsSource={() => {}}
      onArchiveInstead={async () => null}
      onDelete={async () => null}
    />
  </>
);

const wide = (node: React.JSX.Element): React.JSX.Element => (
  <div className="w-[900px]">{node}</div>
);

export const Page: Story = {
  decorators: [(story) => wide(story())],
  render: () => (
    <KnowledgePageHead
      title="Release checklist"
      onList={() => {}}
      onBack={() => {}}
      actions={actions('active')}
    />
  ),
};

export const PageArchived: Story = {
  decorators: [(story) => wide(story())],
  render: () => (
    <KnowledgePageHead
      title="Release checklist"
      onList={() => {}}
      onBack={() => {}}
      tag={<Tag>Archived</Tag>}
      actions={actions('archived')}
    />
  ),
};

export const PageVersions: Story = {
  decorators: [(story) => wide(story())],
  render: () => (
    <KnowledgePageHead
      title="Versions"
      within={{ label: 'Release checklist', onPress: () => {} }}
      onList={() => {}}
      onBack={() => {}}
      actions={actions('active')}
    />
  ),
};

const editHead = (
  props: Partial<React.ComponentProps<typeof KnowledgeEditHead>>,
): React.JSX.Element => (
  <KnowledgeEditHead
    title="Release checklist"
    phone={false}
    stale={false}
    busy={false}
    formId="f"
    isNew={false}
    onList={() => {}}
    onBack={() => {}}
    onCancel={() => {}}
    onReload={() => {}}
    {...props}
  />
);

export const Editing: Story = {
  decorators: [(story) => wide(story())],
  render: () => editHead({}),
};

export const ChangedElsewhere: Story = {
  decorators: [(story) => wide(story())],
  render: () => editHead({ stale: true }),
};

export const DeletedElsewhere: Story = {
  decorators: [(story) => wide(story())],
  render: () => editHead({ gone: true }),
};

export const PhoneChangedElsewhere: Story = {
  render: () => editHead({ phone: true, stale: true }),
};
