import type { Meta, StoryObj } from '@storybook/react-vite';

import { aKnowledgeDocument } from '../__fixtures__/knowledge';
import { KnowledgeDocHead, KnowledgeEditHead } from './knowledge-doc-head';

const meta: Meta<typeof KnowledgeDocHead> = {
  title: 'Knowledge/KnowledgeDocHead',
  component: KnowledgeDocHead,
  args: {
    document: aKnowledgeDocument(),
    nameOf: () => 'Global',
    changedAt: '2026-11-03T10:00:00.000Z',
    phone: false,
    versions: 7,
    waitingKind: null,
    part: 'document',
    asSource: false,
    listToggle: null,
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
};

export default meta;
type Story = StoryObj<typeof KnowledgeDocHead>;

export const Active: Story = {};

export const Archived: Story = {
  args: { document: aKnowledgeDocument({ status: 'archived' }) },
};

export const WithListToggle: Story = {
  args: { listToggle: { shown: false, onToggle: () => {} } },
};

export const Phone: Story = {
  args: { phone: true },
  decorators: [(story) => <div className="w-[390px]">{story()}</div>],
};

export const PhoneChangeWaiting: Story = {
  ...Phone,
  args: { phone: true, waitingKind: 'change' },
};

export const Editing: Story = {
  render: () => (
    <KnowledgeEditHead
      title="Release checklist"
      phone={false}
      stale={false}
      busy={false}
      formId="f"
      isNew={false}
      listToggle={null}
      onCancel={() => {}}
      onReload={() => {}}
    />
  ),
};

export const ChangedElsewhere: Story = {
  render: () => (
    <KnowledgeEditHead
      title="Release checklist"
      phone={false}
      stale
      busy={false}
      formId="f"
      isNew={false}
      listToggle={null}
      onCancel={() => {}}
      onReload={() => {}}
    />
  ),
};

export const PhoneChangedElsewhere: Story = {
  render: () => (
    <div className="w-[360px]">
      <KnowledgeEditHead
        title="Release checklist"
        phone
        stale
        busy={false}
        formId="f"
        isNew={false}
        listToggle={null}
        onCancel={() => {}}
        onReload={() => {}}
      />
    </div>
  ),
};

export const DeletedElsewhere: Story = {
  render: () => (
    <KnowledgeEditHead
      title="Release checklist"
      phone={false}
      stale={false}
      gone
      busy={false}
      formId="f"
      isNew={false}
      listToggle={null}
      onCancel={() => {}}
      onReload={() => {}}
    />
  ),
};
