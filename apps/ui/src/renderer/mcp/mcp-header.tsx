import { Ellipsis, Import, Plus, RefreshCw, Search } from 'lucide-react';

import type { LiveValue } from '../components/live-value';
import { SearchField } from '../components/search-panel';
import { Button } from '../components/ui/button';
import { PHONE_TOUCH_TILE_CLASS } from '../components/ui/touch-reach';
import { cn } from '../components/ui/utils';
import { ON_YOUR_MAC } from '../remote/on-your-mac';
import { BoardMenu } from '../tasks/board-menu';

const ICON_BUTTON_CLASS = cn(
  'text-foreground max-sm:rounded-full',
  PHONE_TOUCH_TILE_CLASS,
);

/** The header's right side: search, the project, the filter, Add and what is done to the whole list. */
export function ConnectionsHeaderActions({
  search,
  project,
  filter,
  remote,
  onAdd,
  onBringIn,
  onCheckAll,
}: {
  /** Absent while the list is short enough to read at a glance. */
  search: {
    query: LiveValue<string>;
    /** A field in the header; a narrow window opens it under the header instead. */
    inHeader: boolean;
    open: boolean;
    onToggle: () => void;
  } | null;
  /** Whose connections the page shows, and so whose switches. */
  project: React.ReactNode;
  filter: React.ReactNode;
  remote: boolean;
  onAdd: (() => void) | undefined;
  onBringIn: (() => void) | undefined;
  /** Absent with nothing to check. */
  onCheckAll: (() => void) | undefined;
}): React.JSX.Element {
  return (
    <div className="flex items-center gap-[8px] max-sm:gap-[4px]">
      {search === null ? null : search.inHeader ? (
        <SearchField
          query={search.query}
          label="Search connections"
          placeholder="Search connections"
          clearable
          className="w-[220px] min-w-0"
          inputClassName="h-control"
        />
      ) : (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="Search connections"
          title="Search connections"
          aria-pressed={search.open}
          className={ICON_BUTTON_CLASS}
          onClick={search.onToggle}>
          <Search
            aria-hidden="true"
            className="size-[14px] max-sm:size-[20px]"
          />
        </Button>
      )}
      {project}
      {filter}
      {remote ? null : (
        <Button
          type="button"
          title="Add a connection"
          disabled={onAdd === undefined}
          onClick={onAdd}>
          <Plus aria-hidden="true" />
          Add
        </Button>
      )}
      <BoardMenu
        label="Connections"
        groups={[
          {
            items: [
              {
                value: 'bring-in',
                label: 'Bring in from your agent apps…',
                hint: remote ? ON_YOUR_MAC : undefined,
                icon: <Import aria-hidden="true" className="size-[16px]" />,
                disabled: onBringIn === undefined,
              },
              {
                value: 'check',
                label: 'Check all now',
                icon: <RefreshCw aria-hidden="true" className="size-[16px]" />,
                disabled: onCheckAll === undefined,
              },
            ],
          },
        ]}
        onSelect={(value) =>
          value === 'check' ? onCheckAll?.() : onBringIn?.()
        }
        trigger={(props) => (
          <Button
            {...props}
            type="button"
            variant="ghost"
            size="icon"
            aria-label="More for connections"
            title="More"
            className={ICON_BUTTON_CLASS}>
            <Ellipsis
              aria-hidden="true"
              className="size-[14px] max-sm:size-[20px]"
            />
          </Button>
        )}
      />
    </div>
  );
}
