import { AppWindow, ArrowUpRight, MessageSquare, X } from 'lucide-react';
import type { ComponentProps } from 'react';

import { RowActionsMenu } from './row-actions-menu';
import {
  STACKED_ACTION_HEIGHT,
  STACKED_ACTION_VARIANT,
  ThreadActionButton,
  type ThreadActionForm,
  ThreadHeadIcon,
} from './thread-head';
import { cn } from './ui/utils';
import { useNarrowViewport } from './use-narrow-viewport';

type Emphasis = 'secondary' | 'quiet';

const OPEN_CHAT_TITLE =
  "Open this thread's chat beside the page, without leaving it";
const GO_TO_TITLE = "Go to this thread's page in Chats";

/**
 * A card's press after its ways into the thread — Dismiss, Archive, Retry: a
 * button of the row on a wide screen, an entry of the card's ⋯ menu on a phone.
 * `value` names it, and the button's slot is the card's slot followed by it.
 */
export interface ThreadCardSecondaryAction {
  value: string;
  /** The word on the button and in the menu. */
  word: string;
  /** The accessible name, naming the thread. */
  label: string;
  /** The tooltip, saying what it does. */
  title: string;
  icon: React.ReactNode;
  onPress: () => void;
  busy?: boolean;
}

/** Dismiss a thread's card on every device, until its next finish brings a new one. */
export function dismissCardAction(
  title: string,
  onDismiss: () => void,
): ThreadCardSecondaryAction {
  return {
    value: 'dismiss',
    word: 'Dismiss',
    label: `Dismiss ${title}`,
    title:
      "Remove this card on every device; the thread's next finish brings a new one",
    icon: <X aria-hidden="true" />,
    onPress: onDismiss,
  };
}

/**
 * A thread card's action row, in the one order every card uses: `lead` (the
 * card's main press, Reply where it has one), Open chat (the thread shown where
 * the page shows threads), Go to thread (its page in Chats), the secondary
 * presses, then the ⋯ menu. On a wide screen the secondary presses are buttons
 * of the row and no ⋯ is drawn; on a phone they move into the ⋯ menu, so the row
 * keeps the main press and the two ways in. New popup is not in the row: each
 * card draws `ThreadPopOutButton` at its top. Each part is drawn only when
 * given; none given draws nothing.
 */
export function ThreadCardActions({
  slot,
  title,
  lead,
  onOpen,
  onGoTo,
  secondary = [],
  emphasis,
  form,
  iconOnly = false,
}: {
  slot: string;
  /** The thread's title, which the buttons' labels name. */
  title: string;
  lead?: React.ReactNode;
  onOpen: (() => void) | null;
  onGoTo: (() => void) | null;
  secondary?: readonly ThreadCardSecondaryAction[];
  /** How the presses stand among a Needs you gallery card's footer buttons. */
  emphasis?: Emphasis;
  form?: ThreadActionForm;
  /** Draws the two ways in as icon buttons, named by their tooltips, for a head with no room for their words. */
  iconOnly?: boolean;
}): React.JSX.Element | null {
  const phone = useNarrowViewport();
  const inRow = phone ? [] : secondary;
  const inMenu = phone ? secondary : [];
  if (
    (lead ?? null) === null &&
    onOpen === null &&
    onGoTo === null &&
    secondary.length === 0
  ) {
    return null;
  }
  return (
    <>
      {lead}
      {onOpen === null ? null : iconOnly ? (
        <ThreadHeadIcon
          slot={`${slot}-open-chat`}
          label={`Open the chat of ${title}`}
          title={OPEN_CHAT_TITLE}
          icon={<MessageSquare aria-hidden="true" />}
          onClick={onOpen}
        />
      ) : (
        <ThreadActionButton
          slot={`${slot}-open-chat`}
          label={`Open the chat of ${title}`}
          title={OPEN_CHAT_TITLE}
          icon={<MessageSquare aria-hidden="true" />}
          emphasis={emphasis}
          form={form}
          onClick={onOpen}>
          Open chat
        </ThreadActionButton>
      )}
      {onGoTo === null ? null : iconOnly ? (
        <ThreadHeadIcon
          slot={`${slot}-go`}
          label={`Go to ${title}`}
          title={GO_TO_TITLE}
          icon={<ArrowUpRight aria-hidden="true" />}
          onClick={onGoTo}
        />
      ) : (
        <ThreadActionButton
          slot={`${slot}-go`}
          label={`Go to ${title}`}
          title={GO_TO_TITLE}
          icon={<ArrowUpRight aria-hidden="true" />}
          emphasis={emphasis}
          form={form}
          onClick={onGoTo}>
          Go to thread
        </ThreadActionButton>
      )}
      {inRow.map((action) => (
        <ThreadCardSecondaryButton
          key={action.value}
          slot={`${slot}-${action.value}`}
          action={action}
          emphasis={emphasis}
          form={form}
        />
      ))}
      {inMenu.length === 0 ? null : (
        <ThreadCardMoreMenu
          slot={`${slot}-more`}
          title={title}
          actions={inMenu}
          variant={form === 'stacked' ? STACKED_ACTION_VARIANT : undefined}
          className={
            form === 'stacked'
              ? cn(STACKED_ACTION_HEIGHT, 'w-[44px]')
              : undefined
          }
        />
      )}
    </>
  );
}

/**
 * New popup: the thread's chat in a window of its own, drawn at the top of a
 * card. Null where the view cannot pop a thread out (a phone).
 */
export function ThreadPopOutButton({
  slot,
  title,
  onPopOut,
}: {
  slot: string;
  /** The thread's title, which the button's label names. */
  title: string;
  onPopOut: (() => void) | null;
}): React.JSX.Element | null {
  if (onPopOut === null) {
    return null;
  }
  return (
    <ThreadHeadIcon
      slot={`${slot}-new-popup`}
      label={`Open ${title} in a new popup`}
      title="Open this thread's chat in a window of its own"
      icon={<AppWindow aria-hidden="true" />}
      onClick={onPopOut}
    />
  );
}

/** A secondary press drawn as a button of its card's row. */
export function ThreadCardSecondaryButton({
  slot,
  action,
  emphasis,
  form,
}: {
  slot: string;
  action: ThreadCardSecondaryAction;
  emphasis?: ComponentProps<typeof ThreadActionButton>['emphasis'];
  form?: ThreadActionForm;
}): React.JSX.Element {
  return (
    <ThreadActionButton
      slot={slot}
      label={action.label}
      title={action.title}
      icon={action.icon}
      emphasis={emphasis}
      form={form}
      busy={action.busy}
      onClick={() => action.onPress()}>
      {action.word}
    </ThreadActionButton>
  );
}

/** The ⋯ menu of a phone's card: its secondary presses, each as an entry. */
function ThreadCardMoreMenu({
  slot,
  title,
  actions,
  variant,
  className,
}: {
  slot: string;
  /** The thread's title, which the trigger's label and tooltip name. */
  title: string;
  actions: readonly ThreadCardSecondaryAction[];
  variant?: ComponentProps<typeof RowActionsMenu>['variant'];
  className?: string;
}): React.JSX.Element | null {
  return (
    <RowActionsMenu
      slot={slot}
      label={`More actions for ${title}`}
      items={actions.map((action) => ({
        value: action.value,
        label: action.word,
        icon: action.icon,
        title: action.title,
      }))}
      onSelect={(value) =>
        actions.find((action) => action.value === value)?.onPress()
      }
      variant={variant}
      className={className}
    />
  );
}
