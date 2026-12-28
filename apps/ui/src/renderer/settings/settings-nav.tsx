import { ChevronLeft, ChevronRight } from 'lucide-react';
import type * as React from 'react';

import { CountBadge } from '../components/count-badge';
import {
  type LiveValue,
  useLiveValue,
  useLiveValueFact,
} from '../components/live-value';
import { SearchField } from '../components/search-panel';
import { cn } from '../components/ui/utils';
import type { CatalogEntry } from './settings-catalog';
import {
  SECTION_ICON,
  SECTION_LABEL,
  SETTINGS_NAV,
  type SettingsSection,
} from './settings-sections';

export interface SettingsNavProps {
  section: SettingsSection;
  /** On a phone, whether a section's screen is shown instead of this list. */
  sectionOpen: boolean;
  narrow: boolean;
  onOpen: (section: SettingsSection) => void;
  /** What waits on the user, by section. */
  counts: Partial<Record<SettingsSection, number>>;
  countTitles: Partial<Record<SettingsSection, string>>;
  /** The phone list's value at the right ("3 ready", "On"). */
  values: Partial<Record<SettingsSection, string>>;
  /** Sections of what is switched off. */
  hidden: readonly SettingsSection[];
  query: LiveValue<string>;
  /** The settings a search text finds; the list reads it as the text is typed. */
  resultsOf: (query: string) => readonly CatalogEntry[];
  onPick: (entry: CatalogEntry) => void;
  resultCount: (entry: CatalogEntry) => number;
  /** The phone list's back press, to More. */
  onBack?: () => void;
}

export function settingPath(entry: CatalogEntry): string {
  return SECTION_LABEL[entry.section];
}

/**
 * The column of sections beside a section's page: its title, the search across
 * settings, then the sections under their four headings. On a phone it is a
 * page of its own, reached from More.
 */
export function SettingsNav(props: SettingsNavProps): React.JSX.Element {
  const { narrow, sectionOpen, onBack, query } = props;
  const searching = useLiveValueFact(query, (text) => text.trim() !== '');
  return (
    <nav
      aria-label="Settings sections"
      data-slot="settings-nav"
      className={cn(
        'flex w-[224px] shrink-0 flex-col overflow-hidden border-r border-border bg-sidebar max-lg:w-[208px]',
        'max-sm:w-full max-sm:border-r-0 max-sm:bg-background',
        sectionOpen && 'max-sm:hidden',
      )}>
      <header className="flex h-page-header shrink-0 items-center px-[16px] max-sm:h-[52px] max-sm:gap-[6px] max-sm:px-[10px]">
        {narrow && onBack !== undefined ? (
          <button
            type="button"
            title="Back to More"
            aria-label="Back to More"
            onClick={onBack}
            className="flex size-[32px] items-center justify-center rounded-control text-foreground transition-colors duration-fast ease-standard hover:bg-accent focus-outline max-sm:size-touch">
            <ChevronLeft aria-hidden="true" className="size-[20px]" />
          </button>
        ) : null}
        <h1 className="type-page-header text-foreground max-sm:text-[17px] max-sm:font-semibold">
          Settings
        </h1>
      </header>
      <SearchField
        query={query}
        label="Search settings"
        placeholder="Search settings"
        clearable
        className="mx-[10px] mb-[6px] shrink-0 max-sm:mx-[12px] max-sm:mb-[4px]"
        inputClassName="h-[30px] max-sm:h-[34px]"
      />
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto pb-[12px]">
        {searching ? <SearchResults {...props} /> : <SectionList {...props} />}
      </div>
    </nav>
  );
}

const GROUP_HEADING =
  'shrink-0 px-[16px] pt-[12px] pb-[4px] text-[11.5px] text-hint max-sm:px-[16px] max-sm:pt-[14px] max-sm:pb-[6px] max-sm:text-[13px]';

const PHONE_BLOCK =
  'max-sm:mx-[12px] max-sm:flex max-sm:flex-col max-sm:divide-y max-sm:divide-border max-sm:rounded-card max-sm:bg-card';

function SectionList({
  section,
  sectionOpen,
  narrow,
  onOpen,
  counts,
  countTitles,
  values,
  hidden,
}: SettingsNavProps): React.JSX.Element {
  return (
    <>
      {SETTINGS_NAV.map((group) => (
        <div key={group.title} className="flex flex-col">
          <h2 className={GROUP_HEADING}>{group.title}</h2>
          <ul className={cn('m-0 flex list-none flex-col p-0', PHONE_BLOCK)}>
            {group.sections
              .filter((key) => !hidden.includes(key))
              .map((key) => {
                const Icon = SECTION_ICON[key];
                const current = section === key && (sectionOpen || !narrow);
                const count = counts[key] ?? 0;
                const value = values[key];
                return (
                  <li key={key} className="flex">
                    <button
                      type="button"
                      data-section={key}
                      aria-current={current ? 'page' : undefined}
                      onClick={() => onOpen(key)}
                      className={cn(
                        'group/section mx-[8px] flex h-[30px] min-w-0 flex-1 items-center gap-[9px] rounded-control px-[8px] text-left text-[13px] text-muted-foreground transition-colors duration-fast ease-standard hover:bg-card focus-outline',
                        current &&
                          'bg-accent font-medium text-foreground hover:bg-accent',
                        'max-sm:mx-0 max-sm:h-[44px] max-sm:gap-[12px] max-sm:rounded-none max-sm:px-[14px] max-sm:text-[15px] max-sm:font-normal max-sm:text-foreground max-sm:hover:bg-accent',
                      )}>
                      <Icon
                        aria-hidden="true"
                        className={cn(
                          'size-[16px] shrink-0 text-hint',
                          current && 'text-foreground',
                          'max-sm:text-muted-foreground',
                        )}
                      />
                      <span className="min-w-0 flex-1 truncate">
                        {SECTION_LABEL[key]}
                      </span>
                      {narrow && value !== undefined ? (
                        <span className="shrink-0 text-[13px] text-hint">
                          {value}
                        </span>
                      ) : null}
                      {count > 0 ? (
                        <span
                          data-slot="section-count"
                          title={countTitles[key]}
                          className="flex shrink-0">
                          <CountBadge count={count} />
                        </span>
                      ) : null}
                      <ChevronRight
                        aria-hidden="true"
                        className="size-[16px] shrink-0 text-hint sm:hidden"
                      />
                    </button>
                  </li>
                );
              })}
          </ul>
        </div>
      ))}
    </>
  );
}

function SearchResults({
  query,
  resultsOf,
  onPick,
  resultCount,
}: SettingsNavProps): React.JSX.Element {
  const results = resultsOf(useLiveValue(query));
  if (results.length === 0) {
    return (
      <p
        data-slot="settings-search-empty"
        className="px-[16px] pt-[12px] text-[12.5px] text-muted-foreground">
        No setting matches
      </p>
    );
  }
  return (
    <div className="flex flex-col">
      <h2 className={GROUP_HEADING}>
        {results.length} {results.length === 1 ? 'setting' : 'settings'}
      </h2>
      <ul className={cn('m-0 flex list-none flex-col p-0', PHONE_BLOCK)}>
        {results.map((entry) => {
          const count = resultCount(entry);
          return (
            <li key={entry.id} className="flex">
              <button
                type="button"
                data-setting-result={entry.id}
                onClick={() => onPick(entry)}
                className="mx-[8px] flex min-h-row min-w-0 flex-1 items-center gap-[8px] rounded-control px-[8px] text-left transition-colors duration-fast ease-standard hover:bg-card focus-outline max-sm:mx-0 max-sm:rounded-none max-sm:px-[14px] max-sm:hover:bg-accent">
                <span className="flex min-w-0 flex-1 flex-col gap-[1px]">
                  <span className="truncate text-[13px] text-foreground max-sm:text-[15px]">
                    {entry.label}
                  </span>
                  <span className="truncate text-[11.5px] text-hint max-sm:text-[13px]">
                    {settingPath(entry)}
                  </span>
                </span>
                {count > 0 ? (
                  <span className="flex shrink-0">
                    <CountBadge count={count} />
                  </span>
                ) : null}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
