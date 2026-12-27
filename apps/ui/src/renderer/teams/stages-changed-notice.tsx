import { TriangleAlert } from 'lucide-react';
import { useRef } from 'react';

import { Button } from '../components/ui/button';
import { useFocusHandOff } from '../components/ui/return-focus';

/** The same stages were changed here and elsewhere: what the other side did, and whose stages stand. */
export function StagesChangedNotice({
  difference,
  onSaveMine,
  onUseTheirs,
}: {
  /** How the stages read from the file differ from the last ones saved here. */
  difference: string;
  onSaveMine: () => void;
  onUseTheirs: () => void;
}): React.JSX.Element {
  const root = useRef<HTMLDivElement | null>(null);
  useFocusHandOff(root);
  return (
    <div
      ref={root}
      role="status"
      data-slot="stages-changed-notice"
      className="flex flex-col gap-[8px] type-meta">
      <p className="m-0 flex items-start gap-[8px]">
        <TriangleAlert
          aria-hidden="true"
          className="mt-[2px] size-[14px] shrink-0 text-attention"
        />
        <span className="min-w-0 wrap-anywhere">
          <span className="font-medium text-attention">
            The stages changed elsewhere, so yours are not saved.
          </span>{' '}
          <span className="line-clamp-4 text-muted-foreground">
            {difference}
          </span>
        </span>
      </p>
      <div className="flex flex-wrap justify-end gap-[8px]">
        <Button type="button" variant="secondary" onClick={onUseTheirs}>
          Use the new ones
        </Button>
        <Button type="button" onClick={onSaveMine}>
          Save mine
        </Button>
      </div>
    </div>
  );
}
