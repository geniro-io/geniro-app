import { ArrowUpRight, Check, X } from 'lucide-react';
import type { ComponentProps } from 'react';

import { RowActionsMenu } from './row-actions-menu';
import {
  ThreadActionButton,
  type ThreadActionForm,
  ThreadHeadIcon,
} from './thread-head';
import { useNarrowViewport } from './use-narrow-viewport';

type Emphasis = 'secondary' | 'quiet';

const GO_TO_TITLE = 'Open this chat';

export const ACKNOWLEDGE_TITLE =
  'Take this off Needs you on every device. The chat goes on, and nothing is sent to it';

/**
 * A card's press after its way into the chat — Hide, Archive, Try again: a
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

/** Hide a chat's card on every device, until its next finish brings a new one. */
export function dismissCardAction(
  title: string,
  onDismiss: () => void,
): ThreadCardSecondaryAction {
  return {
    value: 'dismiss',
    word: 'Hide',
    label: `Hide ${title}`,
    title:
      'Remove this card on every device and keep the chat; its next finish brings a new one',
    icon: <X aria-hidden="true" />,
    onPress: onDismiss,
  };
}

/** The same for a chat that asks for a decision and may still work: it lowers the ask alone. */
export function acknowledgeDecisionAction(
  title: string,
  onAcknowledge: () => void,
): ThreadCardSecondaryAction {
  return {
    ...dismissCardAction(title, onAcknowledge),
    word: 'Got it',
    label: `Got it: ${title}`,
    title: ACKNOWLEDGE_TITLE,
    icon: <Check aria-hidden="true" />,
  };
}

/**
 * A thread card's action row, in the one order every card uses: `lead` (the
 * card's main press, Reply where it has one), Open chat,
 * the secondary presses, then the ⋯ menu. On a wide screen the secondary presses
 * are buttons of the row and no ⋯ is drawn; on a phone they move into the ⋯
 * menu, so the row keeps the main press and the way in. Each part is drawn only
 * when given; none given draws nothing.
 */
export function ThreadCardActions({
  slot,
  title,
  lead,
  onGoTo,
  secondary = [],
  emphasis,
  iconOnly = false,
}: {
  slot: string;
  /** The thread's title, which the buttons' labels name. */
  title: string;
  lead?: React.ReactNode;
  onGoTo: (() => void) | null;
  secondary?: readonly ThreadCardSecondaryAction[];
  /** How the presses stand among a Needs you gallery card's footer buttons. */
  emphasis?: Emphasis;
  /** Draws the way in as an icon button, named by its tooltip, for a head with no room for its words. */
  iconOnly?: boolean;
}): React.JSX.Element | null {
  const phone = useNarrowViewport();
  const inRow = phone ? [] : secondary;
  const inMenu = phone ? secondary : [];
  if ((lead ?? null) === null && onGoTo === null && secondary.length === 0) {
    return null;
  }
  return (
    <>
      {lead}
      {onGoTo === null ? null : iconOnly ? (
        <ThreadHeadIcon
          slot={`${slot}-go`}
          label={`Open ${title}`}
          title={GO_TO_TITLE}
          icon={<ArrowUpRight aria-hidden="true" />}
          onClick={onGoTo}
        />
      ) : (
        <ThreadActionButton
          slot={`${slot}-go`}
          label={`Open ${title}`}
          title={GO_TO_TITLE}
          icon={<ArrowUpRight aria-hidden="true" />}
          emphasis={emphasis}
          onClick={onGoTo}>
          Open chat
        </ThreadActionButton>
      )}
      {inRow.map((action) => (
        <ThreadCardSecondaryButton
          key={action.value}
          slot={`${slot}-${action.value}`}
          action={action}
          emphasis={emphasis}
        />
      ))}
      {inMenu.length === 0 ? null : (
        <ThreadCardMoreMenu
          slot={`${slot}-more`}
          title={title}
          actions={inMenu}
        />
      )}
    </>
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
export function ThreadCardMoreMenu({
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
