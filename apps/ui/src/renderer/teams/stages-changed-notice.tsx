import { TriangleAlert } from 'lucide-react';
import { useRef } from 'react';

import { Button } from '../components/ui/button';
import { useFocusHandOff } from '../components/ui/return-focus';
import type { StageClash } from './stage-doc';

/** The same stages were changed here and elsewhere: what each side says, and whose stages stand. */
export function StagesChangedNotice({
  clashes,
  onSaveMine,
  onUseTheirs,
}: {
  /** Everything the two sides say differently. */
  clashes: readonly StageClash[];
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
      className="flex flex-col gap-[8px] type-meta max-sm:text-[13px]">
      <p className="m-0 flex items-start gap-[8px] font-medium text-attention">
        <TriangleAlert
          aria-hidden="true"
          className="mt-[2px] size-[14px] shrink-0"
        />
        The stages changed elsewhere, so yours are not saved. Only one side can
        stay.
      </p>
      <ul className="m-0 flex max-h-[32dvh] list-none flex-col gap-[8px] overflow-y-auto p-0 pl-[22px]">
        {clashes.map(({ what, mine, theirs }, index) => (
          <li key={index} className="flex min-w-0 flex-col gap-[2px]">
            <span className="wrap-anywhere text-foreground">{what}</span>
            <dl className="m-0 grid grid-cols-[auto_minmax(0,1fr)] gap-x-[8px] gap-y-[2px] text-muted-foreground">
              <dt className="text-hint">Mine</dt>
              <dd className="m-0 whitespace-pre-line wrap-anywhere">{mine}</dd>
              <dt className="text-hint">New</dt>
              <dd className="m-0 whitespace-pre-line wrap-anywhere">
                {theirs}
              </dd>
            </dl>
          </li>
        ))}
      </ul>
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
