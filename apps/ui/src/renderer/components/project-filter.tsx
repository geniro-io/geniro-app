import { useRef, useState } from 'react';

import { FilterButton } from './filter-button';
import { BottomSheet, BottomSheetOptions } from './ui/bottom-sheet';
import { Menu } from './ui/menu';
import { PHONE_TOUCH_TILE_CLASS } from './ui/touch-reach';
import { useNarrowViewport } from './use-narrow-viewport';

const ALL = '';
const ALL_LABEL = 'All projects';

/** The project a page's list is narrowed to, remembered on this device under `storageKey`. */
export function useProjectChoice<T extends { id: string }>(
  storageKey: string,
  projects: readonly T[] | null,
): {
  /** The chosen project; null shows every project, as does one that is gone. */
  picked: T | null;
  /** A remembered choice whose project list has not been read yet. */
  pending: boolean;
  choose: (projectId: string | null) => void;
} {
  const [chosen, setChosen] = useState(() => localStorage.getItem(storageKey));
  const choose = (projectId: string | null): void => {
    setChosen(projectId);
    if (projectId === null) {
      localStorage.removeItem(storageKey);
    } else {
      localStorage.setItem(storageKey, projectId);
    }
  };
  return {
    picked: projects?.find((project) => project.id === chosen) ?? null,
    pending: chosen !== null && projects === null,
    choose,
  };
}

/** Which project a page's list shows: a menu at the filter button, a bottom sheet on a phone. Nothing while there is no project. */
export function ProjectFilter({
  projects,
  picked,
  onChoose,
}: {
  /** Null while they load. */
  projects: readonly { id: string; name: string }[] | null;
  picked: { id: string; name: string } | null;
  onChoose: (projectId: string | null) => void;
}): React.JSX.Element | null {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const phone = useNarrowViewport();
  if (projects !== null && projects.length === 0) {
    return null;
  }
  const options = [
    { value: ALL, label: ALL_LABEL },
    ...(projects ?? []).map(({ id, name }) => ({ value: id, label: name })),
  ];
  const pick = (value: string): void => {
    setOpen(false);
    onChoose(value === ALL ? null : value);
  };
  return (
    <span className="relative inline-flex min-w-0">
      <FilterButton
        ref={triggerRef}
        data-menu-trigger
        aria-haspopup="listbox"
        label={phone && picked !== null ? `Project: ${picked.name}` : 'Project'}
        words={phone ? null : (picked?.name ?? ALL_LABEL)}
        narrowed={picked !== null}
        open={open}
        className={phone ? PHONE_TOUCH_TILE_CLASS : undefined}
        wordsClassName="max-w-[160px] @max-[900px]/page-header:sr-only"
        onClick={() => setOpen((shown) => !shown)}
      />
      {phone ? (
        <BottomSheet open={open} onClose={() => setOpen(false)} title="Project">
          <BottomSheetOptions
            options={options}
            value={picked?.id ?? ALL}
            onSelect={pick}
          />
        </BottomSheet>
      ) : (
        <Menu
          open={open}
          side="bottom"
          align="end"
          anchor="viewport"
          triggerRef={triggerRef}
          value={picked?.id ?? ALL}
          groups={[{ items: options }]}
          onSelect={pick}
          onClose={() => setOpen(false)}
        />
      )}
    </span>
  );
}
