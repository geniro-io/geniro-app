import { History } from 'lucide-react';
import { Fragment, useEffect, useMemo, useState } from 'react';

import {
  CHANGELOG_KIND_HEADING,
  CHANGELOG_KINDS,
  type ChangelogKind,
  type ChangelogRelease,
  mergeSections,
} from '../../shared/changelog';
import { compareVersions, isPrerelease } from '../../shared/version';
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
import { Expand } from '../components/ui/expand';
import { FoldChevron } from '../components/ui/fold-chevron';
import { rowVariants } from '../components/ui/row';
import { Select, type SelectGroup } from '../components/ui/select';
import { cn } from '../components/ui/utils';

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
      needle !== '' &&
      ((release.version ?? '').includes(needle) ||
        (release.notes ?? '').toLowerCase().includes(needle));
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
    const noteShown =
      release.notes !== undefined &&
      kind === null &&
      (needle === '' || versionMatches);
    return sections.length > 0 || noteShown ? [{ ...release, sections }] : [];
  });
}

/** How Settings → What's new splits the releases: the running beta's changes, the releases with a note, and the older ones. */
export interface ChangelogParts {
  /** The changes of every beta since the last stable, while this app runs a beta; null otherwise. */
  beta: {
    version: string;
    since: string | null;
    release: ChangelogRelease;
  } | null;
  /** Releases shown open: each with a note, and the changes no release carries yet. */
  noted: ChangelogRelease[];
  /** Releases without a note, folded under Earlier releases once any release has a note. */
  earlier: ChangelogRelease[];
}

export function changelogParts(
  releases: readonly ChangelogRelease[],
  current: string | null,
): ChangelogParts {
  const betas = releases.filter((release) => release.prerelease === true);
  const rest = releases.filter((release) => release.prerelease !== true);
  const anyNote = rest.some((release) => release.notes !== undefined);
  const since =
    rest.find((release) => release.version !== null)?.version ?? null;
  return {
    beta:
      current !== null && isPrerelease(current) && betas.length > 0
        ? {
            version: current,
            since,
            release: {
              version: current,
              date: null,
              prerelease: true,
              sections: mergeSections(
                [],
                betas.flatMap((release) => release.sections),
              ),
            },
          }
        : null,
    noted: anyNote
      ? rest.filter(
          (release) => release.notes !== undefined || release.version === null,
        )
      : [],
    earlier: anyNote
      ? rest.filter(
          (release) => release.notes === undefined && release.version !== null,
        )
      : rest,
  };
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
 * Settings → What's new: the changelog compiled into this build, newest first,
 * searchable, narrowed by kind of change, with a jump to any version. On a beta,
 * a Beta block on top holds every change since the last stable. Each release
 * with a hand-written note shows it above its changes; the older releases fold
 * under Earlier releases, which opens by itself while a search or a kind
 * narrows them. The rule separates the versions this profile has seen from the
 * new ones.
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
  const [earlierOpen, setEarlierOpen] = useState(false);
  const parts = useMemo(
    () => changelogParts(releases, current),
    [releases, current],
  );
  const narrowedByText = useLiveValueFact(query, (text) => text.trim() !== '');
  const narrowed = narrowedByText || kind !== null;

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
  }, [jumpTo, earlierOpen, expanded]);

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
  const folded = parts.noted.length > 0;
  const betaBlock =
    parts.beta === null ? null : (
      <BetaBlock beta={parts.beta} query={query} kind={kind} />
    );
  const listed = [...parts.noted, ...parts.earlier];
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
            releases={listed}
            query={query}
            kind={kind}
            onJump={(value, index) => {
              if (
                folded &&
                parts.earlier.some(
                  (release) => (release.version ?? UNRELEASED) === value,
                )
              ) {
                setEarlierOpen(true);
              }
              if (index - parts.noted.length >= CHANGELOG_PAGE) {
                setExpanded(true);
              }
              setJumpTo(value);
            }}
          />
        </div>
      </div>
      {folded ? (
        <>
          <ChangelogResults
            lead={betaBlock}
            releases={parts.noted}
            summaryOver={listed}
            query={query}
            kind={kind}
            current={current}
            seenThrough={seenThrough}
            expanded
            setExpanded={setExpanded}
          />
          <EarlierReleases
            count={parts.earlier.length}
            open={earlierOpen || narrowed}
            onToggle={() => setEarlierOpen(!earlierOpen)}
            locked={narrowed}>
            <ChangelogResults
              releases={parts.earlier}
              query={query}
              kind={kind}
              current={current}
              seenThrough={seenThrough}
              expanded={expanded}
              setExpanded={setExpanded}
            />
          </EarlierReleases>
        </>
      ) : (
        <ChangelogResults
          lead={betaBlock}
          releases={parts.earlier}
          summaryOver={listed}
          query={query}
          kind={kind}
          current={current}
          seenThrough={seenThrough}
          expanded={expanded}
          setExpanded={setExpanded}
        />
      )}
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

/** The running beta's changes since the last stable, searched and narrowed like the rest. */
function BetaBlock({
  beta,
  query,
  kind,
}: {
  beta: NonNullable<ChangelogParts['beta']>;
  query: LiveValue<string>;
  kind: ChangelogKind | null;
}): React.JSX.Element | null {
  const [release] = useFilteredReleases([beta.release], query, kind);
  if (release === undefined) {
    return null;
  }
  return (
    <div
      data-slot="changelog-beta"
      className="rounded-card bg-card px-[16px] pt-[14px]">
      <ChangelogVersion
        release={release}
        current
        heading={`Beta ${beta.version}`}
        subheading={
          beta.since === null
            ? 'Changes not in a stable release yet'
            : `Changes since ${beta.since}`
        }
      />
    </div>
  );
}

/** The fold every release without a note sits under, once a release has one. */
function EarlierReleases({
  count,
  open,
  locked,
  onToggle,
  children,
}: {
  count: number;
  open: boolean;
  /** Held open while a search or a kind narrows the list. */
  locked: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <section
      data-slot="changelog-earlier"
      className="flex flex-col border-t border-border pt-[6px]">
      <button
        type="button"
        aria-expanded={open}
        aria-controls="changelog-earlier-list"
        disabled={locked}
        title={
          locked
            ? 'Open while a search or a kind of change narrows the list'
            : open
              ? 'Hide the earlier releases'
              : 'Show every earlier release'
        }
        onClick={onToggle}
        className={cn(
          rowVariants({ gap: 2 }),
          'h-[36px] w-full rounded-lg px-[4px] text-left transition-colors focus-outline is-hover:bg-accent disabled:cursor-default disabled:is-hover:bg-transparent',
        )}>
        <FoldChevron open={open} className="size-[14px] text-hint" />
        <span className="type-group-title">Earlier releases</span>
        <span className="text-[12px] text-hint tabular-nums">{count}</span>
      </button>
      <Expand open={open} id="changelog-earlier-list">
        {open ? <div className="pt-[10px]">{children}</div> : null}
      </Expand>
    </section>
  );
}

/** The jump-to-version list; it reads the search as it is typed, so the page does not. */
function ChangelogJump({
  releases,
  query,
  kind,
  onJump,
}: {
  releases: readonly ChangelogRelease[];
  query: LiveValue<string>;
  kind: ChangelogKind | null;
  /** The picked version and its place among the filtered releases. */
  onJump: (value: string, index: number) => void;
}): React.JSX.Element {
  const filtered = useFilteredReleases(releases, query, kind);
  return (
    <div className="w-[136px] max-sm:hidden">
      <Select
        groups={versionGroups(filtered)}
        value={null}
        placeholder="Jump to version"
        searchPlaceholder="Find a version"
        onValueChange={(value) =>
          onJump(
            value,
            filtered.findIndex(
              (release) => (release.version ?? UNRELEASED) === value,
            ),
          )
        }
        disabled={filtered.length === 0}
        aria-label="Jump to version"
        title="Scroll to one version’s changes"
      />
    </div>
  );
}

/** The summary and the versions the search and the kind leave; the page only holds them. */
function ChangelogResults({
  lead,
  releases,
  summaryOver,
  query,
  kind,
  current,
  seenThrough,
  expanded,
  setExpanded,
}: {
  /** Drawn under the summary line, above the list: the Beta block. */
  lead?: React.ReactNode;
  releases: readonly ChangelogRelease[];
  /** Draws the summary line, and the empty state, over these releases (this list and any other the page shows). */
  summaryOver?: readonly ChangelogRelease[];
  query: LiveValue<string>;
  kind: ChangelogKind | null;
  current: string | null;
  seenThrough: string | null;
  expanded: boolean;
  setExpanded: (next: boolean) => void;
}): React.JSX.Element | null {
  const filtered = useFilteredReleases(releases, query, kind);
  const narrowedByText = useLiveValueFact(query, (text) => text.trim() !== '');
  const narrowed = narrowedByText || kind !== null;
  const shown =
    expanded || filtered.length <= CHANGELOG_PAGE
      ? filtered
      : filtered.slice(0, CHANGELOG_PAGE);
  const boundary = seenBoundary(shown, seenThrough);

  const counted = useFilteredReleases(summaryOver ?? [], query, kind);
  const entryCount = countEntries(counted);
  const releasedCount = (summaryOver ?? []).filter(
    (r) => r.version !== null,
  ).length;
  const summary = narrowed
    ? entryCount.toLocaleString() +
      ' matching ' +
      (entryCount === 1 ? 'change' : 'changes') +
      ' in ' +
      counted.length.toLocaleString() +
      ' ' +
      (counted.length === 1 ? 'version' : 'versions')
    : releasedCount.toLocaleString() + ' versions';
  return (
    <>
      {summaryOver === undefined ? null : (
        <p className="text-[12px] text-hint" data-slot="changelog-summary">
          {summary}
          {current === null ? null : ' · this app is ' + current}
        </p>
      )}
      {lead}
      {filtered.length === 0 ? (
        summaryOver !== undefined && counted.length === 0 ? (
          <EmptyState icon={<History />}>No changes match.</EmptyState>
        ) : null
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
