import { ArrowUp } from 'lucide-react';

import { useCardLayout } from '../components/transcript-card';
import { Button } from '../components/ui/button';
import { Spinner } from '../components/ui/spinner';
import { cn } from '../components/ui/utils';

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
  onClick,
}: {
  label: string;
  title: string;
  disabled: boolean;
  busy: boolean;
  onClick: () => void;
}): React.JSX.Element {
  const press = useComposerPressClass();
  return (
    <Button
      type="button"
      size="icon"
      className={cn(
        press,
        'text-primary-foreground disabled:bg-accent disabled:text-hint disabled:opacity-100',
      )}
      aria-label={label}
      aria-disabled={busy}
      disabled={disabled}
      title={title}
      onClick={onClick}>
      {busy ? (
        <Spinner className="size-4 text-primary-foreground" />
      ) : (
        <ArrowUp className="size-4 shrink-0" />
      )}
    </Button>
  );
}
