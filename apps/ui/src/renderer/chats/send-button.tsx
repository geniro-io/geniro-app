import { ArrowUp, Square } from 'lucide-react';
import { type ComponentProps, createContext, use } from 'react';

import { SplitButton } from '../components/split-button';
import { useCardLayout } from '../components/transcript-card';
import { Button } from '../components/ui/button';
import { Spinner } from '../components/ui/spinner';
import { PHONE_TOUCH_REACH_CLASS } from '../components/ui/touch-reach';
import { cn } from '../components/ui/utils';

/**
 * True for the moment after dictated text landed: a press to send is still
 * taken for one more to finish, so the send says it is unavailable. The
 * composer provides it; `data-sends` marks the presses it is about.
 */
export const SendHeldContext = createContext(false);

/** The size of a press beside the composer's field: square, and in a gallery card on a phone the touch size. */
export function useComposerPressClass(): string {
  const gallery = useCardLayout() === 'gallery';
  return cn(
    'size-[30px] shrink-0 rounded-[9px] p-0',
    gallery && 'max-sm:size-[44px] max-sm:rounded-[11px]',
  );
}

/**
 * The composer's send press: a filled square with the arrow, dimmed while there
 * is nothing to send. The arrow takes the primary's own foreground, because the
 * icon size would otherwise paint it muted. In a gallery card on a phone it
 * takes the touch size.
 */
export function SendButton({
  label,
  title,
  disabled,
  busy,
  sending = false,
  icon = <ArrowUp className="size-4 shrink-0" />,
  className,
  onClick,
}: {
  label: string;
  title: string;
  disabled: boolean;
  busy: boolean;
  /** The message is on its way, which assistive tech hears as busy. */
  sending?: boolean;
  icon?: React.ReactNode;
  className?: string;
  onClick: () => void;
}): React.JSX.Element {
  const press = useComposerPressClass();
  const held = use(SendHeldContext);
  return (
    <Button
      type="button"
      size="icon"
      data-sends=""
      className={cn(
        press,
        PHONE_TOUCH_REACH_CLASS,
        'text-primary-foreground disabled:bg-accent disabled:text-hint disabled:opacity-100',
        held &&
          'aria-disabled:bg-accent aria-disabled:text-hint aria-disabled:opacity-100',
        className,
      )}
      aria-label={label}
      aria-disabled={busy || held}
      aria-busy={sending || undefined}
      disabled={disabled}
      title={title}
      onClick={held ? undefined : onClick}>
      {busy ? <Spinner className="size-4 text-primary-foreground" /> : icon}
    </Button>
  );
}

/** On a phone the arrow is 40px wide and its 44px press box takes 4px of the gap before Stop, whose own box takes the rest. */
export const QUEUE_ARROW_CLASS =
  'max-sm:w-[40px] max-sm:after:left-[22px] max-sm:after:w-touch';

/** The send of a thread at work: it queues, and its menu sends at once. */
export function QueueButton(
  props: Omit<ComponentProps<typeof SplitButton>, 'held' | 'menuClassName'>,
): React.JSX.Element {
  return (
    <span data-sends="" className="contents">
      <SplitButton
        {...props}
        held={use(SendHeldContext)}
        menuClassName={QUEUE_ARROW_CLASS}
      />
    </span>
  );
}

/** The composer's Stop, at the end of its press row: a red square on its soft ground. */
export const STOP_BUTTON_CLASS = `size-[28px] shrink-0 rounded-[8px] bg-destructive-soft p-0 text-destructive is-hover:bg-destructive-soft is-hover:text-destructive ${PHONE_TOUCH_REACH_CLASS}`;

export function StopGlyph(): React.JSX.Element {
  return <Square className="size-[12px] shrink-0 fill-current" />;
}
