import { Plus } from 'lucide-react';
import type React from 'react';

import { macDialogRow } from '../remote/on-your-mac';
import { isRemoteRuntime } from '../remote/remote-session';
import { PageHeader, PEOPLE_PAGE_COLUMN } from './page-header';
import { RowActionsMenu } from './row-actions-menu';
import { Button } from './ui/button';
import { SegmentedControl } from './ui/segmented-control';
import { PHONE_TOUCH_TILE_CLASS } from './ui/touch-reach';
import { cn } from './ui/utils';
import { useNarrowViewport } from './use-narrow-viewport';

export type LibraryTab = 'agents' | 'teams';

const TABS: readonly { id: LibraryTab; label: string }[] = [
  { id: 'agents', label: 'Agents' },
  { id: 'teams', label: 'Teams' },
];

/**
 * The header of the Agents section: its title, the Agents and Teams switch,
 * and the tab's own actions. A phone draws the switch, and whatever stands
 * with it, on rows of their own under the header.
 */
export function LibraryHeader({
  tab,
  onTab,
  actions,
  search,
}: {
  tab: LibraryTab;
  onTab: (tab: LibraryTab) => void;
  actions: React.ReactNode;
  /** The tab's search field, beside the actions on a wide window. */
  search?: React.ReactNode;
}): React.JSX.Element {
  const narrow = useNarrowViewport();
  const tabs = (
    <SegmentedControl
      ariaLabel="Show"
      options={TABS}
      value={tab}
      onSelect={onTab}
      size={narrow ? 'touch' : undefined}
    />
  );
  return (
    <>
      <PageHeader
        title="Agents"
        saveState={narrow ? undefined : tabs}
        actions={
          <>
            {narrow ? null : search}
            {actions}
          </>
        }
        column={PEOPLE_PAGE_COLUMN}
      />
      {narrow ? (
        <div
          className={cn(
            PEOPLE_PAGE_COLUMN,
            'flex flex-col gap-[8px] pt-[10px]',
          )}>
          {tabs}
          {search}
        </div>
      ) : null}
    </>
  );
}

/** The header's main action, a plus alone on a phone. */
export function LibraryNewButton({
  label,
  onPress,
  compact = false,
}: {
  label: string;
  onPress: () => void;
  /** Show the plus alone on a phone. */
  compact?: boolean;
}): React.JSX.Element {
  return (
    <Button
      type="button"
      className={cn(
        'gap-[6px] rounded-control',
        compact && 'max-sm:rounded-full max-sm:px-0',
        compact && PHONE_TOUCH_TILE_CLASS,
      )}
      onClick={onPress}>
      <Plus aria-hidden="true" className="size-[14px] shrink-0" />
      <span className={compact ? 'max-sm:sr-only' : undefined}>{label}</span>
    </Button>
  );
}

/**
 * Import of a file: a button on a Mac's wide window, a ⋯ row elsewhere, greyed
 * on a paired device since the file dialog is the Mac's.
 */
export function LibraryImportAction({
  menuLabel,
  onImport,
}: {
  menuLabel: string;
  onImport: () => void;
}): React.JSX.Element {
  const narrow = useNarrowViewport();
  if (narrow || isRemoteRuntime()) {
    return (
      <RowActionsMenu
        label={menuLabel}
        items={[{ value: 'import', label: 'Import…', ...macDialogRow() }]}
        onSelect={onImport}
      />
    );
  }
  return (
    <Button
      type="button"
      variant="ghost"
      className="rounded-control text-muted-foreground"
      onClick={onImport}>
      Import…
    </Button>
  );
}
