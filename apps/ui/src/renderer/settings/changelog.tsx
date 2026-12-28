import { History } from 'lucide-react';
import { Fragment, useMemo, useState } from 'react';

import {
  CHANGELOG_KIND_HEADING,
  CHANGELOG_KINDS,
  type ChangelogKind,
  type ChangelogRelease,
  mergeSections,
} from '../../shared/changelog';
import { compareVersions, isPrerelease } from '../../shared/version';
import {
  ChangelogEntryLine,
  ChangelogEntryText,
  ChangelogKindHeading,
  ChangelogKindTag,
  ENTRY_LIST_CLASS,
  formatReleaseDate,
} from '../components/changelog-release';
import { EmptyState } from '../components/empty-state';
import {
  type LiveValue,
  useLiveValue,
  useOwnLiveValue,
} from '../components/live-value';
import { ReleaseNote } from '../components/release-note';
import { Button } from '../components/ui/button';
import { Dialog } from '../components/ui/dialog';
import { Select, type SelectGroup } from '../components/ui/select';
import { Tag } from '../components/ui/tag';
import { cn } from '../components/ui/utils';
import { useNarrowViewport } from '../components/use-narrow-viewport';
import { CHANGELOG_SETTINGS } from './catalog/changelog';
import { ChangelogSearch, namesReleaseDate } from './changelog-search';

/** How many versions show at first, and how many more each "Show older" adds. */
export const CHANGELOG_PAGE = 10;
/** The lines a card shows before the rest moves behind its press. */
export const CARD_LINES = 6;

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
 * A month or a date finds what came out then, a whole version number that release alone.
 */
export function filterReleases(
  releases: readonly ChangelogRelease[],
  query: string,
  kind: ChangelogKind | null,
): ChangelogRelease[] {
  const needle = query.trim().toLowerCase();
  const named = releases.filter((release) => release.version === needle);
  return (named.length > 0 ? named : releases).flatMap((release) => {
    const versionMatches =
      needle !== '' &&
      ((release.version ?? '').includes(needle) ||
        namesReleaseDate(release.date, needle) ||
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

/** How Settings → What’s new splits the releases: the running beta's changes and every release a card stands for. */
export interface ChangelogParts {
  /** The changes of every beta since the last stable, while this app runs a beta; null otherwise. */
  beta: {
    version: string;
    since: string | null;
    release: ChangelogRelease;
  } | null;
  /** Every release a stable build or a group not released yet carries, newest first. */
  releases: ChangelogRelease[];
}

export function changelogParts(
  releases: readonly ChangelogRelease[],
  current: string | null,
): ChangelogParts {
  const betas = releases.filter((release) => release.prerelease === true);
  const rest = releases.filter((release) => release.prerelease !== true);
  const since =
    rest.find((release) => release.version !== null)?.version ?? null;
  return {
    beta:
      current && isPrerelease(current) && betas.length > 0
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
    releases: rest,
  };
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
      className="flex items-center gap-[10px] py-[2px] text-[12px] text-hint max-sm:text-[13px]">
      <span aria-hidden="true" className="h-px flex-1 bg-border" />
      <span>You have seen everything below</span>
      <span aria-hidden="true" className="h-px flex-1 bg-border" />
    </div>
  );
}

/** A release whose note or full list the user opened. */
interface Reading {
  heading: string;
  release: ChangelogRelease;
}

/**
 * Settings → What’s new: the changelog compiled into this build, newest first,
 * a card a version, searchable and narrowed by kind of change. A card holds the
 * version's short lines; its note with the pictures opens on a press, and only
 * then are they drawn. On a beta, a Beta card on top holds every change since
 * the last stable. A rule separates the versions this profile has seen from the
 * new ones.
 */
export function ChangelogPage({
  releases,
  current,
  seenThrough = null,
}: {
  releases: readonly ChangelogRelease[];
  /** The running app's version, marked on its card; null until known. */
  current: string | null;
  /** The newest version this profile has seen; null when none is recorded. */
  seenThrough?: string | null;
}): React.JSX.Element {
  const query = useOwnLiveValue('');
  const [kind, setKind] = useState<ChangelogKind | null>(null);
  const [limit, setLimit] = useState(CHANGELOG_PAGE);
  const [reading, setReading] = useState<Reading | null>(null);
  const parts = useMemo(
    () => changelogParts(releases, current),
    [releases, current],
  );

  const offered = useMemo(
    () => filterReleases(parts.releases, '', kind),
    [parts.releases, kind],
  );

  if (releases.length === 0) {
    return (
      <EmptyState icon={<History />}>
        This build carries no changelog.
      </EmptyState>
    );
  }

  return (
    <div className="flex flex-col gap-[12px]">
      <div
        data-slot="changelog-filters"
        data-setting-id={CHANGELOG_SETTINGS.versions.id}
        className="flex items-center gap-2 rounded-lg data-[highlight=true]:bg-info-soft">
        <ChangelogSearch releases={offered} query={query} />
        <div
          data-slot="changelog-selects"
          className="w-[112px] shrink-0 max-sm:w-[104px]">
          <Select
            groups={KIND_OPTIONS}
            value={kind ?? ALL_KINDS}
            triggerLabel={kind === null ? 'All' : undefined}
            onValueChange={(value) =>
              setKind(value === ALL_KINDS ? null : (value as ChangelogKind))
            }
            className="max-sm:h-touch"
            aria-label="Kind of change"
            title="Show only one kind of change"
          />
        </div>
      </div>
      <ChangelogResults
        parts={parts}
        query={query}
        kind={kind}
        current={current}
        seenThrough={seenThrough}
        limit={limit}
        onOlder={() => setLimit((shown) => shown + CHANGELOG_PAGE)}
        onRead={setReading}
      />
      {reading === null ? null : (
        <FullNote reading={reading} onClose={() => setReading(null)} />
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

/** The cards the search and the kind leave; the page only holds them. */
function ChangelogResults({
  parts,
  query,
  kind,
  current,
  seenThrough,
  limit,
  onOlder,
  onRead,
}: {
  parts: ChangelogParts;
  query: LiveValue<string>;
  kind: ChangelogKind | null;
  current: string | null;
  seenThrough: string | null;
  limit: number;
  onOlder: () => void;
  onRead: (reading: Reading) => void;
}): React.JSX.Element {
  const searching = useLiveValue(query).trim() !== '';
  const filtered = useFilteredReleases(parts.releases, query, kind);
  const betaReleases = useMemo(
    () => (parts.beta === null ? [] : [parts.beta.release]),
    [parts.beta],
  );
  const [beta] = useFilteredReleases(betaReleases, query, kind);
  const originals = useMemo(
    () =>
      new Map(
        parts.releases.map((release) => [
          release.version ?? UNRELEASED,
          release,
        ]),
      ),
    [parts.releases],
  );
  const shown = filtered.slice(0, limit);
  const boundary = seenBoundary(shown, seenThrough);
  const narrowed = searching || kind !== null;
  const matches = countEntries(filtered);

  return (
    <>
      {narrowed ? (
        <p
          data-slot="changelog-summary"
          className="m-0 text-[12px] text-hint max-sm:text-[13px]">
          {matches.toLocaleString()} matching{' '}
          {matches === 1 ? 'change' : 'changes'} in{' '}
          {filtered.length.toLocaleString()}{' '}
          {filtered.length === 1 ? 'version' : 'versions'}
        </p>
      ) : null}
      {parts.beta === null || beta === undefined ? null : (
        <div data-slot="changelog-beta">
          <ChangelogCard
            release={beta}
            original={parts.beta.release}
            heading={`Beta ${parts.beta.version}`}
            subheading={
              parts.beta.since === null
                ? 'Changes not in a stable release yet'
                : `Changes since ${parts.beta.since}`
            }
            current
            allLines={searching}
            onRead={onRead}
          />
        </div>
      )}
      {filtered.length === 0 && (parts.beta === null || beta === undefined) ? (
        <EmptyState icon={<History />}>No changes match.</EmptyState>
      ) : null}
      {shown.map((release, index) => (
        <Fragment key={release.version ?? UNRELEASED}>
          {index === boundary ? <SeenHairline /> : null}
          <ChangelogCard
            release={release}
            original={originals.get(release.version ?? UNRELEASED) ?? release}
            heading={release.version ?? 'Not released yet'}
            current={release.version !== null && release.version === current}
            allLines={searching}
            onRead={onRead}
          />
        </Fragment>
      ))}
      {filtered.length > shown.length ? (
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="self-start max-sm:text-[13px]"
          onClick={onOlder}>
          Show older
        </Button>
      ) : null}
    </>
  );
}

/** The words of a card's press; null when the card already says everything. */
function pressWords(
  original: ChangelogRelease,
  linesShown: number,
): string | null {
  const total = countEntries([original]);
  if (original.notes !== undefined) {
    return 'Read the full note';
  }
  if (total > linesShown) {
    return `Show all ${total.toLocaleString()} changes`;
  }
  return original.sections.some((section) =>
    section.entries.some((entry) => entry.description !== undefined),
  )
    ? 'Read more'
    : null;
}

function ChangelogCard({
  release,
  original,
  heading,
  subheading,
  current,
  allLines,
  onRead,
}: {
  /** The release as the search and the kind leave it. */
  release: ChangelogRelease;
  /** The release with every change, which a press opens. */
  original: ChangelogRelease;
  heading: string;
  subheading?: string;
  current: boolean;
  /** Every matching line rather than the first {@link CARD_LINES}. */
  allLines: boolean;
  onRead: (reading: Reading) => void;
}): React.JSX.Element {
  const lines = release.sections.flatMap((section) =>
    section.entries.map((entry) => ({ kind: section.kind, entry })),
  );
  const shown = allLines ? lines : lines.slice(0, CARD_LINES);
  const press = pressWords(original, shown.length);
  const name =
    release.version === null
      ? 'Not released yet'
      : `Version ${release.version}`;
  return (
    <article
      data-slot="changelog-release"
      aria-label={name}
      className="flex min-w-0 flex-col gap-[8px] rounded-card bg-card px-[14px] py-[12px]">
      <header className="flex min-w-0 items-center gap-[8px]">
        <h3 className="m-0 min-w-0 truncate text-[15px] leading-[1.4] font-semibold tabular-nums">
          {heading}
        </h3>
        {current ? (
          <Tag hue="neutral" className="max-sm:text-[13px]">
            This app
          </Tag>
        ) : null}
        {release.date === null ? null : (
          <time
            dateTime={release.date}
            className="ml-auto shrink-0 text-[12px] whitespace-nowrap text-hint max-sm:text-[13px]">
            {formatReleaseDate(release.date)}
          </time>
        )}
      </header>
      {subheading === undefined ? null : (
        <p className="m-0 text-[12px] text-hint max-sm:text-[13px]">
          {subheading}
        </p>
      )}
      {shown.length === 0 ? null : (
        <ul className="m-0 flex list-none flex-col gap-[6px] p-0">
          {shown.map(({ kind, entry }, index) => (
            <li
              key={index}
              data-kind={kind}
              className="flex min-w-0 items-start gap-[8px]">
              <span className="flex w-[100px] shrink-0 max-sm:w-[106px] max-sm:[&_[data-slot=tag]]:text-[13px]">
                <ChangelogKindTag kind={kind} />
              </span>
              <span className="min-w-0 flex-1 text-[13px] leading-[22px] wrap-anywhere max-sm:text-[15px]">
                <ChangelogEntryText text={entry.text} />
              </span>
            </li>
          ))}
        </ul>
      )}
      {press === null ? null : (
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="-ml-[8px] self-start max-sm:text-[13px]"
          onClick={() =>
            onRead({
              heading: release.prerelease === true ? heading : name,
              release: original,
            })
          }>
          {press}
        </Button>
      )}
    </article>
  );
}

/** One version in full: its note with the pictures, then every change with its description. */
function FullNote({
  reading: { heading, release },
  onClose,
}: {
  reading: Reading;
  onClose: () => void;
}): React.JSX.Element {
  const phone = useNarrowViewport();
  return (
    <Dialog
      open
      onClose={onClose}
      viewer
      fullScreen={phone}
      title={heading}
      className="max-w-2xl">
      <div
        data-slot="changelog-full-note"
        className="flex min-w-0 flex-col gap-[10px] max-sm:px-[16px] max-sm:py-[12px]">
        {release.date === null ? null : (
          <time
            dateTime={release.date}
            className="text-[12px] text-hint max-sm:text-[13px]">
            {formatReleaseDate(release.date)}
          </time>
        )}
        {release.notes === undefined ? null : (
          <ReleaseNote
            markdown={release.notes}
            images={release.noteImages ?? []}
          />
        )}
        {release.sections.map((section) => (
          <section
            key={section.kind}
            data-kind={section.kind}
            className="flex flex-col gap-[4px]">
            <ChangelogKindHeading kind={section.kind} />
            <ul className={cn(ENTRY_LIST_CLASS, 'mt-[2px]')}>
              {section.entries.map((entry, index) => (
                <ChangelogEntryLine
                  key={index}
                  kind={section.kind}
                  entry={entry}
                  marker="quiet"
                  className="text-[13px] leading-[1.55] max-sm:text-[15px]"
                />
              ))}
            </ul>
          </section>
        ))}
      </div>
    </Dialog>
  );
}
