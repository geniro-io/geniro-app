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
import { cn } from './ui/utils';
import { useElementSize } from './use-element-size';
import { useNarrowViewport } from './use-narrow-viewport';

export const IMPORT_LABEL = 'Import from a file';

/** The narrowest header that holds the tabs, a search field, the filter and the actions side by side. */
const SEARCH_FIELD_MIN_WIDTH = 720;

/** The column of a library page: it starts under the header's first tab. */
export const LIBRARY_PAGE_COLUMN =
  'mx-auto w-full max-w-[1480px] px-[20px] max-sm:px-[16px]';

/** What a library page searches, and the text it does it by. */
export interface LibrarySearch {
  query: LiveValue<string>;
  /** "Search agents". */
  label: string;
}

/**
 * The header of the Agents, Teams and Knowledge pages: the page's name, the
 * search, the filter and the page's own actions. On a phone, and in a window too
 * narrow for the field, the search is a magnifier whose field takes the header's
 * place, so nothing under it moves.
 */
export function LibraryHeader({
  view,
  actions,
  search,
  filter,
}: {
  view: 'agents' | 'teams' | 'knowledge';
  actions: React.ReactNode;
  search?: LibrarySearch;
  /** What narrows the list, beside the search. */
  filter?: React.ReactNode;
}): React.JSX.Element {
  const narrow = useNarrowViewport();
  const [measure, { width }] = useElementSize<HTMLDivElement>();
  const compact = narrow || (width > 0 && width < SEARCH_FIELD_MIN_WIDTH);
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
  const close = (): void => {
    search?.query.set('');
    setSearching(false);
  };
  return (
    <div ref={measure} className="shrink-0">
      {compact && search !== undefined && searching === true ? (
        <>
          <div
            role="search"
            className={cn(
              'flex shrink-0 items-center gap-[4px]',
              narrow
                ? 'h-[52px] pr-[6px] pl-[16px]'
                : 'h-page-header border-b border-border pr-[14px] pl-[20px]',
            )}>
            <SearchField
              query={search.query}
              label={search.label}
              placeholder={search.label}
              autoFocus
              clearable
              className="min-w-0 flex-1"
            />
            {filter}
            <Button
              type="button"
              variant="ghost"
              className="max-sm:h-touch rounded-control"
              onClick={close}>
              Cancel
            </Button>
          </div>
          {narrow ? <SectionTabs view={view} /> : null}
        </>
      ) : (
        <SectionHeader
          view={view}
          actions={
            <>
              {search === undefined ? null : compact ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={search.label}
                  autoFocus={searching === false}
                  onClick={() => setSearching(true)}>
                  <Search
                    aria-hidden="true"
                    className="size-[14px] max-sm:size-[20px]"
                  />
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
              {filter}
              {actions}
            </>
          }
        />
      )}
    </div>
  );
}

/** The header's main action, and an empty page's; on a phone the page's `CreatePill` stands for the header's. */
export function LibraryNewButton({
  label,
  onPress,
  disabled,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
}): React.JSX.Element {
  return (
    <Button
      type="button"
      disabled={disabled}
      className="gap-[6px] rounded-control @max-[640px]/page-header:w-control @max-[640px]/page-header:px-0"
      onClick={onPress}>
      <Plus aria-hidden="true" className="size-[14px] shrink-0" />
      <span className="@max-[640px]/page-header:sr-only">{label}</span>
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
