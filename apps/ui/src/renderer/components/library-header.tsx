import { Plus } from 'lucide-react';
import type React from 'react';

import { macDialogRow } from '../remote/on-your-mac';
import { isRemoteRuntime } from '../remote/remote-session';
import { PEOPLE_PAGE_COLUMN } from './page-header';
import { RowActionsMenu } from './row-actions-menu';
import { SectionHeader } from './section-header';
import { Button } from './ui/button';
import { cn } from './ui/utils';
import { useNarrowViewport } from './use-narrow-viewport';

/**
 * The header of the Agents and Teams pages: the section's tabs and the page's
 * own actions. A phone draws the search field on a row of its own under them.
 */
export function LibraryHeader({
  view,
  actions,
  search,
}: {
  view: 'agents' | 'teams';
  actions: React.ReactNode;
  /** The page's search field, beside the actions on a wide window. */
  search?: React.ReactNode;
}): React.JSX.Element {
  const narrow = useNarrowViewport();
  return (
    <>
      <SectionHeader
        view={view}
        actions={
          <>
            {narrow ? null : search}
            {actions}
          </>
        }
        column={PEOPLE_PAGE_COLUMN}
      />
      {narrow && search !== undefined ? (
        <div className={cn(PEOPLE_PAGE_COLUMN, 'pt-[10px]')}>{search}</div>
      ) : null}
    </>
  );
}

/** The header's main action, and an empty page's; on a phone the page's `CreatePill` stands for the header's. */
export function LibraryNewButton({
  label,
  onPress,
}: {
  label: string;
  onPress: () => void;
}): React.JSX.Element {
  return (
    <Button
      type="button"
      className="gap-[6px] rounded-control"
      onClick={onPress}>
      <Plus aria-hidden="true" className="size-[14px] shrink-0" />
      {label}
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
