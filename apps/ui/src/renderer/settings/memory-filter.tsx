import { ListFilter } from 'lucide-react';
import { useRef, useState } from 'react';

import {
  BottomSheet,
  type BottomSheetOption,
  BottomSheetOptions,
} from '../components/ui/bottom-sheet';
import { Button } from '../components/ui/button';
import { Menu, type MenuItem } from '../components/ui/menu';
import { useNarrowViewport } from '../components/use-narrow-viewport';

export interface MemoryFilterAxis {
  id: string;
  label: string;
  value: string;
  /** The value that filters nothing out; the button counts the axes away from it. */
  any: string | null;
  options: readonly BottomSheetOption[];
}

/**
 * The filters of the notes behind one button, which says which notes are shown.
 * The first axis is always one of its values and stands open in the menu; the
 * others open theirs beside it. On a phone every axis is a list of one sheet.
 */
export function MemoryFilter({
  axes,
  onPick,
}: {
  axes: readonly [MemoryFilterAxis, ...MemoryFilterAxis[]];
  onPick: (axis: string, value: string) => void;
}): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const phone = useNarrowViewport();
  const [first, ...rest] = axes;
  const labelOf = (axis: MemoryFilterAxis): string =>
    axis.options.find((option) => option.value === axis.value)?.label ??
    axis.value;
  const narrowed = rest.filter((axis) => axis.value !== axis.any);
  const shown = [first, ...narrowed].map(labelOf).join(', ');

  const items = (axis: MemoryFilterAxis): MenuItem[] =>
    axis.options.map((option) => ({
      value: `${axis.id}\n${option.value}`,
      label: option.label,
      hint: option.hint,
      checked: option.value === axis.value,
    }));

  return (
    <>
      <Button
        ref={triggerRef}
        type="button"
        variant="secondary"
        aria-label={`Filter notes: ${shown}`}
        aria-haspopup={phone ? 'dialog' : 'menu'}
        aria-expanded={open}
        title={shown}
        className="h-[32px] max-w-[50%] min-w-0 shrink-0 max-sm:h-touch max-sm:text-[13px]"
        onClick={() => setOpen((current) => !current)}>
        <ListFilter aria-hidden="true" />
        <span className="min-w-0 truncate">{labelOf(first)}</span>
        {narrowed.length === 0 ? null : (
          <span className="text-muted-foreground tabular-nums">
            +{narrowed.length}
          </span>
        )}
      </Button>
      {phone ? (
        <BottomSheet
          open={open}
          onClose={() => setOpen(false)}
          title="Filter notes"
          done>
          <div className="flex flex-col gap-[14px]">
            {axes.map((axis) => (
              <div key={axis.id} role="group" aria-label={axis.label}>
                <p className="m-0 px-[12px] pb-[4px] text-[13px] text-muted-foreground">
                  {axis.label}
                </p>
                <BottomSheetOptions
                  options={axis.options}
                  value={axis.value}
                  onSelect={(value) => onPick(axis.id, value)}
                />
              </div>
            ))}
          </div>
        </BottomSheet>
      ) : (
        <Menu
          open={open}
          align="end"
          side="bottom"
          anchor="viewport"
          triggerRef={triggerRef}
          className="w-60 min-w-0"
          groups={[
            { label: first.label, items: items(first) },
            {
              items: rest.map((axis) => ({
                value: axis.id,
                label: axis.label,
                hint: labelOf(axis),
                submenu: [{ items: items(axis) }],
              })),
            },
          ]}
          onSelect={(picked) => {
            const [axis, value] = picked.split('\n');
            setOpen(false);
            if (axis !== undefined && value !== undefined) {
              onPick(axis, value);
            }
          }}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}
