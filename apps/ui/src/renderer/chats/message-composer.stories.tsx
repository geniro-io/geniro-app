import type { Meta, StoryObj } from '@storybook/react-vite';
import { ArrowUp } from 'lucide-react';
import { useState } from 'react';

import { createComposerText, useComposerTextFact } from './composer-text';
import { type ComposerLook, MessageComposer } from './message-composer';
import { SendButton } from './send-button';

const SHORT = 'Go with A and add a test for the restart';
const LONG =
  'Go with A, add a test for the restart and check the refunds queue the same way';

function SuggestedField({
  look,
  text,
}: {
  look: ComposerLook;
  text: string;
}): React.JSX.Element {
  const [typed] = useState(() => createComposerText(''));
  const [open, setOpen] = useState(true);
  const empty = useComposerTextFact(typed, (now) => now === '');
  return (
    <MessageComposer
      look={look}
      attachments={[]}
      onRemoveAttachment={() => undefined}
      onAttachFiles={() => undefined}
      onPasteImages={() => false}
      text={typed}
      suggestion={
        open && empty
          ? {
              text,
              take: () => typed.set(text),
              dismiss: () => setOpen(false),
              onShown: null,
            }
          : null
      }
      textareaProps={{
        rows: look === 'line' ? 1 : 2,
        'aria-label': 'Message the agent',
        placeholder: 'Message the agent…',
      }}
      actions={
        <SendButton
          label="Send"
          title="Send"
          icon={<ArrowUp />}
          busy={false}
          disabled={empty}
          onClick={() => undefined}
        />
      }>
      <span className="px-2 text-[13px] text-muted-foreground">Opus 5.6</span>
    </MessageComposer>
  );
}

const meta: Meta<typeof MessageComposer> = {
  title: 'Chats/MessageComposer',
  component: MessageComposer,
};
export default meta;
type Story = StoryObj<typeof MessageComposer>;

export const SuggestedReply: Story = {
  render: () => (
    <div className="flex max-w-[700px] flex-col gap-4 p-4">
      <SuggestedField look="thread" text={SHORT} />
      <SuggestedField look="thread" text={LONG} />
      <SuggestedField look="line" text={LONG} />
      <div className="w-[340px]">
        <SuggestedField look="thread" text={LONG} />
      </div>
    </div>
  ),
};
