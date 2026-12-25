import { TriangleAlert } from 'lucide-react';

import { Button } from '../components/ui/button';

/**
 * Changed elsewhere where the header's one line is too short for it, on a phone
 * or beside an open panel: the whole sentence, wrapping, beside its Reload.
 */
export function ChangedElsewhereNotice({
  label,
  onReload,
  action = 'Reload',
}: {
  label: string;
  onReload: () => void;
  action?: string;
}): React.JSX.Element {
  return (
    <div
      role="status"
      data-slot="changed-elsewhere-notice"
      className="flex items-center gap-[10px] type-meta text-attention">
      <TriangleAlert aria-hidden="true" className="size-[14px] shrink-0" />
      <span className="min-w-0 flex-1 text-pretty">{label}</span>
      <Button
        type="button"
        variant="secondary"
        className="shrink-0"
        onClick={onReload}>
        {action}
      </Button>
    </div>
  );
}
