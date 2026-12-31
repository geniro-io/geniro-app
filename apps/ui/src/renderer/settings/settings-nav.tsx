import { ChevronRight, TriangleAlert } from 'lucide-react';
import type * as React from 'react';

import { CountBadge } from '../components/count-badge';
import {
  type LiveValue,
  useLiveValue,
  useLiveValueFact,
} from '../components/live-value';
import { SearchField } from '../components/search-panel';
import { SideColumnToggle } from '../components/side-column';
import { cn } from '../components/ui/utils';
import { joinNames } from '../onboarding/tour-content';
import { IN_GENIRO_ON_YOUR_MAC } from '../remote/on-your-mac';
import { MacOnlySections } from './mac-only-sections';
import type { CatalogEntry } from './settings-catalog';
import {
  MAC_ONLY_SECTIONS,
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
  /** A paired device: the sections only the Mac can change are one line. */
  remote: boolean;
  onOpen: (section: SettingsSection) => void;
  /** What waits on the user, by section. */
  counts: Partial<Record<SettingsSection, number>>;
  countTitles: Partial<Record<SettingsSection, string>>;
  /** What a section waits for, in words where a bare number would not say it. */
  notes: Partial<Record<SettingsSection, string>>;
  /** The phone list's value at the right ("3 ready", "On"). */
  values: Partial<Record<SettingsSection, string>>;
  /** Sections of what is switched off. */
  hidden: readonly SettingsSection[];
  query: LiveValue<string>;
  /** The settings a search text finds; the list reads it as the text is typed. */
  resultsOf: (query: string) => readonly CatalogEntry[];
  /** Where a paired device's search finds something only the Mac shows. */
  macOnlySectionsOf: (query: string) => readonly SettingsSection[];
  onPick: (entry: CatalogEntry) => void;
  resultCount: (entry: CatalogEntry) => number;
  /** Puts the column away; a phone, whose list is a page, draws no control for it. */
  onHide: () => void;
}

export function settingPath(entry: CatalogEntry): string {
  const section = SECTION_LABEL[entry.section];
  if (entry.label === section) {
    return 'Settings';
  }
  return entry.within === undefined ? section : `${section} · ${entry.within}`;
}

/**
 * The column of sections beside a section's page: its title, the search across
 * settings, then the sections under their four headings. On a phone it is a
 * page of its own.
 */
export function SettingsNav(props: SettingsNavProps): React.JSX.Element {
  const { narrow, sectionOpen, onHide, query } = props;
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
      <header className="flex h-page-header shrink-0 items-center justify-between pr-[8px] pl-[16px] max-sm:h-[52px]">
        <h1 className="type-page-header text-foreground max-sm:type-phone-title">
          Settings
        </h1>
        {narrow ? null : (
          <SideColumnToggle
            column="settings"
            hidden={false}
            onChange={onHide}
          />
        )}
      </header>
      <SearchField
        query={query}
        label="Search settings"
        placeholder="Search settings"
        clearable
        className="mx-[10px] mb-[6px] shrink-0 max-sm:mx-[16px] max-sm:mb-[4px]"
        inputClassName="h-[30px] max-sm:h-touch"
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
  'max-sm:mx-[16px] max-sm:flex max-sm:flex-col max-sm:divide-y max-sm:divide-border max-sm:rounded-card max-sm:bg-card';

function SectionList({
  section,
  sectionOpen,
  narrow,
  remote,
  onOpen,
  counts,
  countTitles,
  notes,
  values,
  hidden,
}: SettingsNavProps): React.JSX.Element {
  return (
    <>
      {SETTINGS_NAV.map((group) => (
        <div key={group.title} className="flex flex-col">
          <h2 className={GROUP_HEADING}>{group.title}</h2>
          <ul className={cn('m-0 flex list-none flex-col p-0', PHONE_BLOCK)}>
            {sectionsOf(group.sections, remote, hidden).map((key) => {
              const Icon = SECTION_ICON[key];
              const current = section === key && (sectionOpen || !narrow);
              const count = counts[key] ?? 0;
              const value = values[key];
              const note = notes[key];
              return (
                <li key={key} className="flex">
                  <button
                    type="button"
                    data-section={key}
                    aria-current={current ? 'page' : undefined}
                    onClick={() => onOpen(key)}
                    className={cn(
                      'group/section mx-[8px] flex h-[30px] min-w-0 flex-1 items-center gap-[9px] rounded-control px-[8px] text-left text-[13px] text-muted-foreground transition-colors duration-fast ease-standard hover:bg-card focus-outline-inset',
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
                    {note !== undefined ? (
                      <span
                        data-slot="section-note"
                        data-focus-tip=""
                        role="img"
                        aria-label={note}
                        title={note}
                        className="flex shrink-0 text-attention">
                        <TriangleAlert
                          aria-hidden="true"
                          className="size-[15px] max-sm:size-[17px]"
                        />
                      </span>
                    ) : narrow && value !== undefined ? (
                      <span className="shrink-0 text-[13px] text-hint">
                        {value}
                      </span>
                    ) : null}
                    {count > 0 && note === undefined ? (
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
      {remote ? <MacOnlySections className="px-[30px] pt-[16px]" /> : null}
    </>
  );
}

function sectionsOf(
  sections: readonly SettingsSection[],
  remote: boolean,
  hidden: readonly SettingsSection[],
): readonly SettingsSection[] {
  return sections.filter(
    (section) =>
      !hidden.includes(section) &&
      !(remote && MAC_ONLY_SECTIONS.includes(section)),
  );
}

function SearchResults({
  query,
  resultsOf,
  macOnlySectionsOf,
  onPick,
  resultCount,
}: SettingsNavProps): React.JSX.Element {
  const text = useLiveValue(query);
  const results = resultsOf(text);
  if (results.length === 0) {
    const onTheMac = [...new Set(macOnlySectionsOf(text))].map(
      (section) => SECTION_LABEL[section],
    );
    return (
      <p
        data-slot="settings-search-empty"
        className="px-[16px] pt-[12px] text-[12.5px] text-muted-foreground max-sm:text-[13px]">
        {onTheMac.length > 0
          ? `You set this up ${IN_GENIRO_ON_YOUR_MAC}, in Settings → ${joinNames(onTheMac)}.`
          : 'No setting matches.'}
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
                className="mx-[8px] flex min-h-row min-w-0 flex-1 items-center gap-[8px] rounded-control px-[8px] text-left transition-colors duration-fast ease-standard hover:bg-card focus-outline-inset max-sm:mx-0 max-sm:rounded-none max-sm:px-[14px] max-sm:py-[8px] max-sm:hover:bg-accent">
                <span className="flex min-w-0 flex-1 flex-col gap-[1px]">
                  <span className="truncate text-[13px] text-foreground max-sm:text-[15px]">
                    {entry.label}
                  </span>
                  <span className="truncate text-[11.5px] font-normal text-hint max-sm:text-[13px]">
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
