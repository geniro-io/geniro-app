import { AppWindow, ArrowUpRight, MessageSquare } from 'lucide-react';

import { RowActionsMenu } from './row-actions-menu';
import { ThreadActionButton, type ThreadActionForm } from './thread-head';

type Emphasis = 'secondary' | 'quiet';

const NEW_POPUP = 'new-popup';

/**
 * The ways a card offers into its thread: Open chat (the thread shown where
 * the page shows threads) and Go to thread (its page in Chats), each drawn
 * only when given, then the ⋯ menu holding New popup where the view can pop a
 * thread out. None given draws nothing.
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
          title="Open this thread's chat beside the page, without leaving it"
          icon={<MessageSquare aria-hidden="true" />}
          emphasis={emphasis}
          form={form}
          onClick={onOpen}>
          Open chat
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
      <ThreadCardMoreMenu
        slot={`${slot}-more`}
        title={title}
        onPopOut={onPopOut}
      />
    </>
  );
}

/**
 * The ⋯ menu of a thread card, holding New popup: the thread's chat in a
 * window of its own. Drawn only where `onPopOut` is given, so a view that
 * cannot pop a thread out (a phone, the Chats page) draws none.
 */
export function ThreadCardMoreMenu({
  slot,
  title,
  onPopOut,
  className,
}: {
  slot: string;
  /** The thread's title, which the trigger's label and tooltip name. */
  title: string;
  onPopOut: (() => void) | null;
  className?: string;
}): React.JSX.Element | null {
  if (onPopOut === null) {
    return null;
  }
  return (
    <RowActionsMenu
      slot={slot}
      label={`More ways to open ${title}`}
      items={[
        {
          value: NEW_POPUP,
          label: 'New popup',
          icon: <AppWindow aria-hidden="true" />,
          title: "Open this thread's chat in a window of its own",
        },
      ]}
      onSelect={(value) => {
        if (value === NEW_POPUP) {
          onPopOut();
        }
      }}
      className={className}
    />
  );
}
