import { Pencil, Zap } from 'lucide-react';

import type { FastAction } from '../../shared/contracts';
import { chipVariants } from '../components/ui/chip';
import { cn } from '../components/ui/utils';

/**
 * The user's own fast actions, as suggestion chips under the composer.
 *
 * One press writes that action's description into the message box — and that is
 * the whole of it. It sends nothing and it touches no chip, so an action is
 * usable under WHATEVER setup the composer is already carrying: the same
 * "review the diff and report findings" is one press whether the folder is this
 * repo or another and whether the agent is claude or cursor.
 *
 * That independence is the feature. An action that also chose the folder and
 * the model would be a second, invisible source of the run's configuration, and
 * pressing one would move chips the user had just set by hand.
 *
 * With NO actions the bar is one muted invitation to write the first one, not
 * nothing at all: the new-chat screen is where a fast action is wanted, and a
 * feature that is invisible until it is already configured can only be found by
 * somebody who went looking through Settings for it.
 */
export function FastActionBar({
  actions,
  onPress,
  onManage,
}: {
  actions: readonly FastAction[];
  onPress: (action: FastAction) => void;
  /** Open the screen where they are edited, or undefined where there is none. */
  onManage?: () => void;
}): React.JSX.Element | null {
  if (actions.length === 0) {
    // Without a way to Settings there is nothing to invite the user TO — the
    // harness case, and the one place drawing nothing is still right.
    if (!onManage) {
      return null;
    }
    return (
      <div
        data-slot="fast-action-bar"
        aria-label="Fast actions"
        role="group"
        className="flex items-center justify-center">
        <button
          type="button"
          data-slot="fast-action-add"
          title="Fast actions are your own prompts — one press writes one into the message box"
          className={cn(
            chipVariants({ interactive: true, look: 'suggestion' }),
          )}
          onClick={onManage}>
          <Zap aria-hidden="true" className="size-[12px]" />
          Add fast actions
        </button>
      </div>
    );
  }
  return (
    <div
      data-slot="fast-action-bar"
      aria-label="Fast actions"
      role="group"
      // WRAPS, unlike the composer shelf directly above the textarea. These sit
      // BELOW the card, where growing downward costs the user nothing — while a
      // row above it pushes the textarea up the pane, which is the defect that
      // shelf was rebuilt around. A user with nine actions gets two lines.
      className="flex flex-wrap items-center justify-center gap-[6px] max-sm:justify-start max-sm:gap-y-[8px]">
      <span className="hidden w-full text-[12px]/[16px] text-hint max-sm:block">
        Fast actions
      </span>
      {actions.map((action) => (
        <button
          key={action.id}
          type="button"
          data-slot="fast-action"
          // The description in full, because the button shows only the name and
          // the text is about to become the user's own message — the one moment
          // before a press when reading it can still change the answer.
          title={action.description}
          aria-label={`Write the fast action “${action.name}” into the message`}
          className={cn(
            chipVariants({ interactive: true, look: 'suggestion' }),
          )}
          onClick={() => onPress(action)}>
          <Zap aria-hidden="true" className="size-[12px] shrink-0" />
          <span className="min-w-0 max-w-[240px] truncate">{action.name}</span>
        </button>
      ))}
      {onManage ? (
        <button
          type="button"
          data-slot="fast-action-manage"
          aria-label="Edit your fast actions"
          title="Edit your fast actions"
          className={cn(
            chipVariants({ interactive: true, look: 'suggestion' }),
          )}
          onClick={onManage}>
          <Pencil aria-hidden="true" className="size-[12px] shrink-0" />
          Edit
        </button>
      ) : null}
    </div>
  );
}
