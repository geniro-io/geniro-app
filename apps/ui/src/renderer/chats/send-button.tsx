import { ArrowUp } from 'lucide-react';

import { Button } from '../components/ui/button';
import { Spinner } from '../components/ui/spinner';

/**
 * The composer's send press: a filled square with the arrow, dimmed while there
 * is nothing to send. The arrow takes the primary's own foreground, because the
 * icon size would otherwise paint it muted.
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
  return (
    <Button
      type="button"
      size="icon"
      className="size-[30px] shrink-0 rounded-[9px] p-0 text-primary-foreground disabled:bg-accent disabled:text-hint disabled:opacity-100"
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
