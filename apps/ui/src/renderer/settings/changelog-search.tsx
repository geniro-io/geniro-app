import { useEffect, useId, useMemo, useRef, useState } from 'react';

import type { ChangelogRelease } from '../../shared/changelog';
import { formatReleaseDate } from '../components/changelog-release';
import { type LiveValue, useLiveValue } from '../components/live-value';
import { SearchField } from '../components/search-panel';
import { popoverSurface } from '../components/ui/popover';
import { cn } from '../components/ui/utils';

/** One released version the search offers. */
export interface VersionSuggestion {
  version: string;
  month: string;
  date: string | null;
}

const UNDATED = 'No date';

function monthOf(date: string | null): string {
  if (date === null) {
    return UNDATED;
  }
  const [year, month] = date.split('-').map(Number);
  return new Date(year ?? 1970, (month ?? 1) - 1, 1).toLocaleDateString(
    'en-US',
    { month: 'long', year: 'numeric' },
  );
}

/** Whether a release's month or date starts with the text; a number shorter than a year is a version's. */
function startsDate(date: string | null, needle: string): boolean {
  return (
    date !== null &&
    !/^\d{0,3}$/.test(needle) &&
    [monthOf(date), formatReleaseDate(date), date].some((text) =>
      text.toLowerCase().startsWith(needle),
    )
  );
}

/** Whether the text names the month or the date a release came out: a whole month's name, or words with a number in them. */
export function namesReleaseDate(date: string | null, needle: string): boolean {
  return (
    startsDate(date, needle) &&
    (/\d/.test(needle) ||
      monthOf(date).toLowerCase().split(' ')[0] === needle.trim())
  );
}

/** The versions whose number holds the text, or whose month or date starts with it; every one while it is empty. */
export function versionSuggestions(
  releases: readonly ChangelogRelease[],
  query: string,
): VersionSuggestion[] {
  const needle = query.trim().toLowerCase();
  return releases.flatMap(({ version, date }) => {
    if (version === null || version === needle) {
      return [];
    }
    return version.includes(needle) || startsDate(date, needle)
      ? [{ version, month: monthOf(date), date }]
      : [];
  });
}

interface MonthGroup {
  month: string;
  items: { suggestion: VersionSuggestion; index: number }[];
}

function byMonth(suggestions: readonly VersionSuggestion[]): MonthGroup[] {
  const groups: MonthGroup[] = [];
  suggestions.forEach((suggestion, index) => {
    let group = groups.at(-1);
    if (group?.month !== suggestion.month) {
      group = { month: suggestion.month, items: [] };
      groups.push(group);
    }
    group.items.push({ suggestion, index });
  });
  return groups;
}

/**
 * The search over the changelog. A press on it, typing or an arrow offers the
 * released versions by month, each with its date; the arrows and Enter, or a
 * press, put one in the field, and the page then shows that version.
 */
export function ChangelogSearch({
  releases,
  query,
}: {
  /** The releases a suggestion may name, newest first. */
  releases: readonly ChangelogRelease[];
  query: LiveValue<string>;
}): React.JSX.Element {
  const text = useLiveValue(query);
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState(-1);
  const listId = useId();
  const highlightedRef = useRef<HTMLButtonElement | null>(null);
  const suggestions = useMemo(
    () => versionSuggestions(releases, text),
    [releases, text],
  );
  const groups = useMemo(() => byMonth(suggestions), [suggestions]);
  const shown = open && suggestions.length > 0;
  const optionId = (index: number): string => `${listId}-${index}`;

  useEffect(() => {
    highlightedRef.current?.scrollIntoView({ block: 'nearest' });
  }, [highlight]);

  const show = (): void => {
    setOpen(true);
    setHighlight(-1);
  };
  const pick = ({ version }: VersionSuggestion): void => {
    query.set(version);
    setOpen(false);
  };

  const onKeyDown = (event: React.KeyboardEvent): void => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (suggestions.length === 0) {
        return;
      }
      event.preventDefault();
      if (!shown) {
        show();
        return;
      }
      const count = suggestions.length;
      setHighlight((current) =>
        event.key === 'ArrowDown'
          ? (current + 1) % count
          : ((current === -1 ? count : current) - 1 + count) % count,
      );
      return;
    }
    if (!shown) {
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      const chosen = suggestions[highlight];
      if (chosen === undefined) {
        setOpen(false);
      } else {
        pick(chosen);
      }
    }
  };

  return (
    <div className="relative min-w-0 flex-1">
      <SearchField
        inputClassName="max-sm:h-touch"
        query={query}
        label="Search the changelog"
        placeholder="Change or version"
        clearable
        inputProps={{
          role: 'combobox',
          autoComplete: 'off',
          'aria-expanded': shown,
          'aria-controls': shown ? listId : undefined,
          'aria-autocomplete': 'list',
          'aria-activedescendant':
            shown && highlight >= 0 ? optionId(highlight) : undefined,
          onClick: () => {
            if (!open) {
              show();
            }
          },
          onBlur: () => setOpen(false),
          onChange: show,
          onKeyDown,
        }}
      />
      {shown ? (
        <div
          id={listId}
          role="listbox"
          aria-label="Versions"
          data-slot="changelog-versions"
          onMouseDown={(event) => event.preventDefault()}
          className={cn(
            popoverSurface,
            'top-full left-0 mt-[4px] max-h-[280px] w-full max-w-[360px] overflow-y-auto overscroll-y-contain p-[4px]',
          )}>
          {groups.map((group) => (
            <div key={group.month} role="group" aria-label={group.month}>
              <div
                aria-hidden="true"
                className="px-[10px] pt-[8px] pb-[4px] text-[12px] text-hint max-sm:text-[13px]">
                {group.month}
              </div>
              {group.items.map(({ suggestion, index }) => (
                <button
                  key={suggestion.version}
                  ref={index === highlight ? highlightedRef : null}
                  id={optionId(index)}
                  type="button"
                  role="option"
                  tabIndex={-1}
                  aria-selected={index === highlight}
                  onMouseMove={() => setHighlight(index)}
                  onClick={() => pick(suggestion)}
                  className={cn(
                    'flex min-h-[30px] w-full items-center gap-[12px] rounded-control px-[10px] text-left text-[13px] text-foreground tabular-nums max-sm:min-h-touch max-sm:text-[15px]',
                    index === highlight && 'bg-accent',
                  )}>
                  <span className="min-w-0 flex-1 truncate font-medium">
                    {suggestion.version}
                  </span>
                  {suggestion.date === null ? null : (
                    <span className="shrink-0 text-[12px] text-hint max-sm:text-[13px]">
                      {formatReleaseDate(suggestion.date)}
                    </span>
                  )}
                </button>
              ))}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
