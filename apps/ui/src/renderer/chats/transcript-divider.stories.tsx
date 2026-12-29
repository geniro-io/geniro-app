import type { Meta, StoryObj } from '@storybook/react-vite';

import { LateResultDivider } from './late-result-divider';
import { NewMessagesDivider } from './new-messages-divider';
import { OlderMessagesControl } from './older-messages-control';
import { TranscriptDivider } from './transcript-divider';

const meta = {
  title: 'Chats/TranscriptDivider',
  component: TranscriptDivider,
  args: { children: 'Yesterday' },
  decorators: [
    (story) => (
      <div className="flex w-[720px] flex-col gap-4 bg-background p-5">
        {story()}
      </div>
    ),
  ],
} satisfies Meta<typeof TranscriptDivider>;

export default meta;
type Story = StoryObj<typeof meta>;

export const DateDivider: Story = {};

export const Compacted: Story = {
  args: { children: 'Conversation compacted · 412k → 38k' },
};

export const ModelChanged: Story = {
  args: { children: 'Model changed to fable' },
};

export const LoadOlder: Story = {
  render: () => (
    <OlderMessagesControl
      loading={false}
      onLoad={() => {}}
      slot="story-older"
    />
  ),
};

export const LoadingConversation: Story = {
  render: () => <TranscriptDivider>Loading conversation…</TranscriptDivider>,
};

const Block = ({ children }: { children: string }): React.JSX.Element => (
  <div className="rounded-card bg-card px-3 py-3 text-[13px]">{children}</div>
);

export const NewMessages: Story = {
  render: () => (
    <div className="flex flex-col gap-2.5">
      <Block>Team activity · 1 call</Block>
      <div className="flex flex-col gap-2.5">
        <NewMessagesDivider from={1} />
        <Block>Team activity · 2 calls</Block>
      </div>
    </div>
  ),
};

export const NewMessagesWithoutRoom: Story = {
  render: () => (
    <div className="flex flex-col gap-2.5">
      <Block>Read on the phone</Block>
      <NewMessagesDivider />
      <Block>Not read yet</Block>
    </div>
  ),
};

export const NewMessagesOnPhone: Story = {
  decorators: [
    (story) => <div className="w-[360px] rounded-md border p-2">{story()}</div>,
  ],
  render: () => (
    <div className="flex flex-col gap-2.5">
      <Block>Team activity · 1 call</Block>
      <div className="flex flex-col gap-2.5">
        <NewMessagesDivider from={1} at="2025-12-24T14:07:00.000Z" />
        <Block>Team activity · 2 calls</Block>
      </div>
    </div>
  ),
};

export const LateScriptResult: Story = {
  render: () => <LateResultDivider tools={['call_agent']} />,
};

export const LateScriptResults: Story = {
  render: () => (
    <div className="flex flex-col gap-4">
      <LateResultDivider tools={['call_agent', 'show_chart']} />
      <LateResultDivider tools={[]} />
      <LateResultDivider
        tools={[
          'read_analyzed_thread_with_a_very_long_tool_name_that_does_not_fit',
          'call_agent',
        ]}
      />
    </div>
  ),
};

export const LateScriptResultOnPhone: Story = {
  decorators: [
    (story) => <div className="w-[360px] rounded-md border">{story()}</div>,
  ],
  render: () => (
    <LateResultDivider tools={['call_agent', 'show_chart', 'sh.run']} />
  ),
};
