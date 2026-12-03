import { Archive, ArchiveRestore } from 'lucide-react';

import { Button } from '../components/ui/button';

/** Stands where the composer would: an archived chat takes no message until it is brought back. */
export function ArchivedBar({
  onUnarchive,
}: {
  onUnarchive: () => void;
}): React.JSX.Element {
  return (
    <div
      data-slot="archived-bar"
      className="flex items-center gap-[10px] rounded-[12px] bg-card px-[14px] py-[12px] text-[13px] text-muted-foreground shadow-[0_0_0_1px_var(--border)]">
      <Archive aria-hidden="true" className="size-[16px] shrink-0" />
      <span className="min-w-0 flex-1">
        This chat is archived. Unarchive it to send a message.
      </span>
      <Button type="button" variant="secondary" onClick={onUnarchive}>
        <ArchiveRestore aria-hidden="true" />
        Unarchive
      </Button>
    </div>
  );
}
