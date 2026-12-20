import { Inbox } from 'lucide-react';

import {
  ATTENTION_CHIP_CLASS,
  ATTENTION_CHIP_ICON_CLASS,
} from '../components/attention-chip';
import { CountBadge } from '../components/count-badge';
import { cn } from '../components/ui/utils';

export interface InboxToggleProps {
  /** The cards waiting on the user, the gallery's count. */
  count: number;
  /** How the waiting cards split by kind, for the tooltip; empty when none wait. */
  split: string;
  /** Whether the gallery it opens is on show. */
  open: boolean;
  /** Icon and count only, the count named in the button's label. */
  phone: boolean;
  onOpen: () => void;
}

export function InboxToggle({
  count,
  split,
  open,
  phone,
  onOpen,
}: InboxToggleProps): React.JSX.Element {
  return (
    <button
      type="button"
      data-slot="command-center-needs-toggle"
      data-waiting={count > 0 ? '' : undefined}
      aria-haspopup="dialog"
      aria-expanded={open}
      aria-label={phone ? `Inbox${count === 0 ? '' : `, ${count}`}` : undefined}
      title={split === '' ? 'Your inbox is empty' : `In your inbox: ${split}`}
      onClick={onOpen}
      className={cn(
        'inline-flex h-control shrink-0 cursor-pointer items-center gap-[6px] rounded-lg px-[10px] text-[12.5px] font-medium whitespace-nowrap transition-colors duration-fast ease-standard focus-outline is-active:opacity-72',
        count > 0
          ? ATTENTION_CHIP_CLASS
          : 'text-muted-foreground is-hover:bg-card is-hover:text-foreground',
        phone && 'h-touch min-w-touch justify-center px-[9px]',
      )}>
      <Inbox
        aria-hidden="true"
        className={cn('size-[14px]', count > 0 && ATTENTION_CHIP_ICON_CLASS)}
      />
      {phone ? null : <span>Inbox</span>}
      {count === 0 ? null : (
        <span data-slot="command-center-needs-count" className="flex">
          <CountBadge count={count} />
        </span>
      )}
    </button>
  );
}
