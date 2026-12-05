import { AppWindow, ArrowUpRight, MessageSquare } from 'lucide-react';

import { ThreadActionButton, type ThreadActionForm } from './thread-head';

type Emphasis = 'secondary' | 'quiet';

/**
 * The ways a card offers into its thread: Open chat (the thread shown where
 * the page shows threads), New popup (its chat in a window of its own) and Go
 * to thread (its page in Chats). Each is drawn only when given; none given
 * draws nothing.
 */
export function ThreadCardActions({
  slot,
  title,
  onOpen,
  onPopOut,
  onGoTo,
  emphasis,
  form,
}: {
  slot: string;
  /** The thread's title, which the buttons' labels name. */
  title: string;
  onOpen: (() => void) | null;
  onPopOut: (() => void) | null;
  onGoTo: (() => void) | null;
  /** How the presses stand among a Needs you gallery card's footer buttons. */
  emphasis?: Emphasis;
  form?: ThreadActionForm;
}): React.JSX.Element | null {
  if (onOpen === null && onPopOut === null && onGoTo === null) {
    return null;
  }
  return (
    <>
      {onOpen === null ? null : (
        <ThreadActionButton
          slot={`${slot}-open-chat`}
          label={`Open the chat of ${title}`}
          title="Show this thread and open its chat here"
          icon={<MessageSquare aria-hidden="true" />}
          emphasis={emphasis}
          form={form}
          onClick={onOpen}>
          Open chat
        </ThreadActionButton>
      )}
      {onPopOut === null ? null : (
        <ThreadActionButton
          slot={`${slot}-popup`}
          label={`Open the chat of ${title} in a new window`}
          title="Open this thread's chat in a window of its own"
          icon={<AppWindow aria-hidden="true" />}
          emphasis={emphasis}
          form={form}
          onClick={onPopOut}>
          New popup
        </ThreadActionButton>
      )}
      {onGoTo === null ? null : (
        <ThreadActionButton
          slot={`${slot}-go`}
          label={`Go to ${title}`}
          title="Go to this thread's page in Chats"
          icon={<ArrowUpRight aria-hidden="true" />}
          emphasis={emphasis}
          form={form}
          onClick={onGoTo}>
          Go to thread
        </ThreadActionButton>
      )}
    </>
  );
}
