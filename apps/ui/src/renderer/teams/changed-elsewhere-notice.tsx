import { TriangleAlert } from 'lucide-react';
import { useRef } from 'react';

import { Button } from '../components/ui/button';
import { useFocusHandOff } from '../components/ui/return-focus';

/**
 * Changed elsewhere where the header's one line is too short for it, on a phone
 * or beside an open panel: the whole sentence, wrapping, beside its Reload.
 */
export function ChangedElsewhereNotice({
  label,
  onReload,
  action = 'Reload',
  busy = false,
}: {
  label: string;
  onReload: () => void;
  action?: string;
  busy?: boolean;
}): React.JSX.Element {
  const root = useRef<HTMLDivElement | null>(null);
  useFocusHandOff(root);
  return (
    <div
      ref={root}
      role="status"
      data-slot="changed-elsewhere-notice"
      className="flex items-center gap-[10px] type-meta text-attention">
      <TriangleAlert aria-hidden="true" className="size-[14px] shrink-0" />
      <span className="min-w-0 flex-1 text-pretty">{label}</span>
      <Button
        type="button"
        variant="secondary"
        className="shrink-0"
        busy={busy}
        onClick={onReload}>
        {action}
      </Button>
    </div>
  );
}
