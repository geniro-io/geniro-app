import { Plus, Search } from 'lucide-react';
import type React from 'react';
import { useEffect, useState } from 'react';

import { macDialogRow } from '../remote/on-your-mac';
import type { LiveValue } from './live-value';
import { RowActionsMenu } from './row-actions-menu';
import { SearchField } from './search-panel';
import { SectionHeader } from './section-header';
import { SectionTabs } from './section-tabs';
import { Button } from './ui/button';
import { useNarrowViewport } from './use-narrow-viewport';

export const IMPORT_LABEL = 'Import from a file';

/** The column of a library page: it starts under the header's first tab. */
export const LIBRARY_PAGE_COLUMN =
  'w-full max-w-[1480px] px-[20px] max-sm:px-[16px]';

/** What a library page searches, and the text it does it by. */
export interface LibrarySearch {
  query: LiveValue<string>;
  /** "Search agents". */
  label: string;
}

/**
 * The header of the Agents and Teams pages: the section's tabs, the search and
 * the page's own actions. On a phone the search is a magnifier whose field
 * takes the title's place, so nothing under it moves.
 */
export function LibraryHeader({
  view,
  actions,
  search,
}: {
  view: 'agents' | 'teams';
  actions: React.ReactNode;
  search?: LibrarySearch;
}): React.JSX.Element {
  const narrow = useNarrowViewport();
  /** False once it was closed, so the focus goes back to the magnifier. */
  const [searching, setSearching] = useState<boolean | null>(() =>
    (search?.query.get() ?? '') === '' ? null : true,
  );
  const offered = search !== undefined;
  useEffect(() => {
    if (!offered) {
      setSearching(null);
    }
  }, [offered]);
  if (narrow && search !== undefined && searching === true) {
    const close = (): void => {
      search.query.set('');
      setSearching(false);
    };
    return (
      <>
        <div
          role="search"
          className="flex h-[52px] shrink-0 items-center gap-[4px] pr-[6px] pl-[16px]">
          <SearchField
            query={search.query}
            label={search.label}
            placeholder={search.label}
            autoFocus
            clearable
            className="min-w-0 flex-1"
          />
          <Button
            type="button"
            variant="ghost"
            className="h-touch rounded-control"
            onClick={close}>
            Cancel
          </Button>
        </div>
        <SectionTabs view={view} />
      </>
    );
  }
  return (
    <SectionHeader
      view={view}
      actions={
        <>
          {search === undefined ? null : narrow ? (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={search.label}
              autoFocus={searching === false}
              onClick={() => setSearching(true)}>
              <Search aria-hidden="true" className="size-[20px]" />
            </Button>
          ) : (
            <SearchField
              query={search.query}
              label={search.label}
              placeholder={search.label}
              clearable
              className="w-[200px] @max-[760px]/page-header:w-[130px]"
            />
          )}
          {actions}
        </>
      }
    />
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

/** The page's ⋯: import of a file, greyed on a paired device since the file dialog is the Mac's. */
export function LibraryImportAction({
  menuLabel,
  onImport,
}: {
  menuLabel: string;
  onImport: () => void;
}): React.JSX.Element {
  return (
    <RowActionsMenu
      label={menuLabel}
      items={[{ value: 'import', label: IMPORT_LABEL, ...macDialogRow() }]}
      onSelect={onImport}
      menuClassName="w-60"
    />
  );
}
