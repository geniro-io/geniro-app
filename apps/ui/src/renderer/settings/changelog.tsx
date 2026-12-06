import { History } from 'lucide-react';
import { Fragment, useEffect, useMemo, useState } from 'react';

import {
  CHANGELOG_KIND_HEADING,
  CHANGELOG_KINDS,
  type ChangelogKind,
  type ChangelogRelease,
} from '../../shared/changelog';
import { compareVersions } from '../../shared/version';
import {
  ChangelogVersion,
  releaseAnchorId,
} from '../components/changelog-release';
import { EmptyState } from '../components/empty-state';
import {
  type LiveValue,
  useLiveValue,
  useLiveValueFact,
  useOwnLiveValue,
} from '../components/live-value';
import { SearchField } from '../components/search-panel';
import { ShowAllButton } from '../components/show-all';
import { Select, type SelectGroup } from '../components/ui/select';

/** How many of the newest releases show before "Show all". */
export const CHANGELOG_PAGE = 20;

const ALL_KINDS = 'all';
const UNRELEASED = 'unreleased';

const KIND_OPTIONS: SelectGroup[] = [
  {
    items: [
      { value: ALL_KINDS, label: 'All changes' },
      ...CHANGELOG_KINDS.map((kind) => ({
        value: kind,
        label: CHANGELOG_KIND_HEADING[kind],
      })),
    ],
  },
];

/**
 * The releases holding a change of `kind` (or any, for null) whose text,
 * description or version contains `query`; each keeps only its matching entries.
 */
export function filterReleases(
  releases: readonly ChangelogRelease[],
  query: string,
  kind: ChangelogKind | null,
): ChangelogRelease[] {
  const needle = query.trim().toLowerCase();
  return releases.flatMap((release) => {
    const versionMatches =
      needle !== '' && (release.version ?? '').includes(needle);
    const sections = release.sections
      .filter((section) => kind === null || section.kind === kind)
      .map((section) => ({
        ...section,
        entries:
          needle === '' || versionMatches
            ? section.entries
            : section.entries.filter((entry) =>
                (entry.text + ' ' + (entry.description ?? ''))
                  .toLowerCase()
                  .includes(needle),
              ),
      }))
      .filter((section) => section.entries.length > 0);
    return sections.length > 0 ? [{ ...release, sections }] : [];
  });
}

function monthOf(date: string | null): string {
  if (date === null) {
    return 'Not released yet';
  }
  const [year, month] = date.split('-').map(Number);
  return new Date(year ?? 1970, (month ?? 1) - 1, 1).toLocaleDateString(
    'en-US',
    { month: 'long', year: 'numeric' },
  );
}

/** The jump menu: every listed version, grouped under its month. */
function versionGroups(releases: readonly ChangelogRelease[]): SelectGroup[] {
  const groups: SelectGroup[] = [];
  for (const release of releases) {
    const label = monthOf(release.date);
    let group = groups.at(-1);
    if (group?.label !== label) {
      group = { label, items: [] };
      groups.push(group);
    }
    group.items.push({
      value: release.version ?? UNRELEASED,
      label: release.version ?? 'Not released yet',
    });
  }
  return groups;
}

function countEntries(releases: readonly ChangelogRelease[]): number {
  return releases.reduce(
    (sum, release) =>
      sum +
      release.sections.reduce(
        (inner, section) => inner + section.entries.length,
        0,
      ),
    0,
  );
}

/**
 * The index of the first release this profile has already seen, when newer
 * releases come before it: the rule is drawn above that one. Nothing is drawn
 * without a record, or when the releases shown are all new or all seen.
 */
export function seenBoundary(
  releases: readonly ChangelogRelease[],
  seenThrough: string | null,
): number {
  if (seenThrough === null) {
    return -1;
  }
  const index = releases.findIndex(
    (release) =>
      release.version !== null &&
      compareVersions(release.version, seenThrough) <= 0,
  );
  return index > 0 ? index : -1;
}

function SeenHairline(): React.JSX.Element {
  return (
    <div
      data-slot="changelog-seen"
      className="flex items-center gap-[10px] py-[2px] text-[12px] text-hint">
      <span aria-hidden="true" className="h-px flex-1 bg-border" />
      <span>You have seen everything below</span>
      <span aria-hidden="true" className="h-px flex-1 bg-border" />
    </div>
  );
}

/**
 * Settings → What's new: the whole changelog compiled into this build, newest
 * first, searchable, narrowed by kind of change, with a jump to any version.
 * The rule separates the versions this profile has seen from the new ones.
 */
export function ChangelogPage({
  releases,
  current,
  seenThrough = null,
}: {
  releases: readonly ChangelogRelease[];
  /** The running app's version, marked on its release; null until known. */
  current: string | null;
  /** The newest version this profile has seen; null when none is recorded. */
  seenThrough?: string | null;
}): React.JSX.Element {
  const query = useOwnLiveValue('');
  const [kind, setKind] = useState<ChangelogKind | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [jumpTo, setJumpTo] = useState<string | null>(null);

  if (releases.length === 0) {
    return (
      <EmptyState icon={<History />}>
        This build carries no changelog.
      </EmptyState>
    );
  }

  const allChangesLabel = (
    <>
      <span className="max-sm:hidden">All changes</span>
      <span className="sm:hidden">All</span>
    </>
  );
  return (
    <div className="flex flex-col gap-[14px]">
      <div data-slot="changelog-filters" className="flex items-center gap-2">
        <SearchField
          className="min-w-0 flex-1"
          query={query}
          label="Search the changelog"
          placeholder="Search changes or a version"
        />
        <div data-slot="changelog-selects" className="flex shrink-0 gap-2">
          <div className="w-[120px] max-sm:w-[72px]">
            <Select
              groups={KIND_OPTIONS}
              value={kind ?? ALL_KINDS}
              triggerLabel={kind === null ? allChangesLabel : undefined}
              onValueChange={(value) =>
                setKind(value === ALL_KINDS ? null : (value as ChangelogKind))
              }
              aria-label="Kind of change"
              title="Show only one kind of change"
            />
          </div>
          <ChangelogJump
            releases={releases}
            query={query}
            kind={kind}
            setExpanded={setExpanded}
            setJumpTo={setJumpTo}
          />
        </div>
      </div>
      <ChangelogResults
        releases={releases}
        query={query}
        kind={kind}
        current={current}
        seenThrough={seenThrough}
        expanded={expanded}
        setExpanded={setExpanded}
        jumpTo={jumpTo}
        setJumpTo={setJumpTo}
      />
    </div>
  );
}

function useFilteredReleases(
  releases: readonly ChangelogRelease[],
  query: LiveValue<string>,
  kind: ChangelogKind | null,
): ChangelogRelease[] {
  const text = useLiveValue(query);
  return useMemo(
    () => filterReleases(releases, text, kind),
    [releases, text, kind],
  );
}

/** The jump-to-version list; it reads the search as it is typed, so the page does not. */
function ChangelogJump({
  releases,
  query,
  kind,
  setExpanded,
  setJumpTo,
}: {
  releases: readonly ChangelogRelease[];
  query: LiveValue<string>;
  kind: ChangelogKind | null;
  setExpanded: (next: boolean) => void;
  setJumpTo: (value: string | null) => void;
}): React.JSX.Element {
  const filtered = useFilteredReleases(releases, query, kind);
  return (
    <div className="w-[136px] max-sm:hidden">
      <Select
        groups={versionGroups(filtered)}
        value={null}
        placeholder="Jump to version"
        searchPlaceholder="Find a version"
        onValueChange={(value) => {
          const index = filtered.findIndex(
            (release) => (release.version ?? UNRELEASED) === value,
          );
          if (index >= CHANGELOG_PAGE) {
            setExpanded(true);
          }
          setJumpTo(value);
        }}
        disabled={filtered.length === 0}
        aria-label="Jump to version"
        title="Scroll to one version’s changes"
      />
    </div>
  );
}

/** The summary and the versions the search and the kind leave; the page only holds them. */
function ChangelogResults({
  releases,
  query,
  kind,
  current,
  seenThrough,
  expanded,
  setExpanded,
  jumpTo,
  setJumpTo,
}: {
  releases: readonly ChangelogRelease[];
  query: LiveValue<string>;
  kind: ChangelogKind | null;
  current: string | null;
  seenThrough: string | null;
  expanded: boolean;
  setExpanded: (next: boolean) => void;
  jumpTo: string | null;
  setJumpTo: (value: string | null) => void;
}): React.JSX.Element {
  const filtered = useFilteredReleases(releases, query, kind);
  const narrowedByText = useLiveValueFact(query, (text) => text.trim() !== '');
  const narrowed = narrowedByText || kind !== null;
  const shown =
    expanded || filtered.length <= CHANGELOG_PAGE
      ? filtered
      : filtered.slice(0, CHANGELOG_PAGE);
  const boundary = seenBoundary(shown, seenThrough);

  useEffect(() => {
    if (jumpTo === null) {
      return;
    }
    const target = document.getElementById(
      releaseAnchorId(jumpTo === UNRELEASED ? null : jumpTo),
    );
    if (target) {
      target.scrollIntoView?.({ block: 'start', behavior: 'smooth' });
      setJumpTo(null);
    }
  }, [jumpTo, shown, setJumpTo]);

  const entryCount = countEntries(filtered);
  const releasedCount = releases.filter((r) => r.version !== null).length;
  const summary = narrowed
    ? entryCount.toLocaleString() +
      ' matching ' +
      (entryCount === 1 ? 'change' : 'changes') +
      ' in ' +
      filtered.length.toLocaleString() +
      ' ' +
      (filtered.length === 1 ? 'version' : 'versions')
    : releasedCount.toLocaleString() + ' versions';
  return (
    <>
      <p className="text-[12px] text-hint" data-slot="changelog-summary">
        {summary}
        {current === null ? null : ' · this app is ' + current}
      </p>
      {filtered.length === 0 ? (
        <EmptyState icon={<History />}>No changes match.</EmptyState>
      ) : (
        <div className="flex flex-col">
          {shown.map((release, index) => (
            <Fragment key={release.version ?? UNRELEASED}>
              {index === boundary ? <SeenHairline /> : null}
              <ChangelogVersion
                release={release}
                current={
                  release.version !== null && release.version === current
                }
                ruled={index > 0 && index !== boundary}
              />
            </Fragment>
          ))}
          <ShowAllButton
            className="mt-[14px] self-center"
            total={filtered.length}
            limit={CHANGELOG_PAGE}
            expanded={expanded}
            onToggle={() => setExpanded(!expanded)}
            noun="versions"
          />
        </div>
      )}
    </>
  );
}
