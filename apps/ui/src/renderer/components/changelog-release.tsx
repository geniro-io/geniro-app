import { cva } from 'class-variance-authority';
import { Bug, Cog, type LucideIcon, Sparkles, TrendingUp } from 'lucide-react';
import type React from 'react';

import {
  CHANGELOG_KIND_HEADING,
  type ChangelogEntry,
  type ChangelogKind,
  type ChangelogRelease,
} from '../../shared/changelog';
import { ReleaseNote } from './release-note';
import { Tag, type TagHue } from './ui/tag';
import { cn } from './ui/utils';

const KIND_ICON: Record<ChangelogKind, LucideIcon> = {
  new: Sparkles,
  improved: TrendingUp,
  fixed: Bug,
  internal: Cog,
};

const KIND_HUE: Record<ChangelogKind, TagHue> = {
  new: 'sky',
  improved: 'green',
  fixed: 'violet',
  internal: 'neutral',
};

const markerVariants = cva('mt-2 size-1.5 shrink-0 rounded-full', {
  variants: {
    kind: {
      new: 'bg-info',
      improved: 'bg-success',
      fixed: 'bg-violet',
      internal: 'bg-muted-foreground',
      quiet: 'bg-hint',
    },
  },
});

export const ENTRY_LIST_CLASS = 'm-0 flex list-none flex-col gap-1.5 p-0';

const INLINE = /(\*\*[^*]+\*\*|`[^`]+`)/g;

/** An entry's **bold** and code spans; everything else is plain text. */
export function ChangelogEntryText({
  text,
}: {
  text: string;
}): React.JSX.Element {
  return (
    <>
      {text.split(INLINE).map((part, index) => {
        if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
          return (
            <strong key={index} className="font-semibold text-foreground">
              {part.slice(2, -2)}
            </strong>
          );
        }
        if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
          return (
            <code
              key={index}
              className="rounded bg-muted px-1 py-0.5 font-mono text-[0.85em]">
              {part.slice(1, -1)}
            </code>
          );
        }
        return part;
      })}
    </>
  );
}

/** `2026-11-23` as the reader's calendar day, e.g. "Nov 23, 2026". */
export function formatReleaseDate(date: string): string {
  const [year, month, day] = date.split('-').map(Number);
  if (!year || !month || !day) {
    return date;
  }
  return new Date(year, month - 1, day).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

/** A kind's label: its icon in the kind's hue on its soft fill, the word in ink. */
export function ChangelogKindTag({
  kind,
}: {
  kind: ChangelogKind;
}): React.JSX.Element {
  const Icon = KIND_ICON[kind];
  return (
    <Tag variant="kind" hue={KIND_HUE[kind]} icon={<Icon />}>
      {CHANGELOG_KIND_HEADING[kind]}
    </Tag>
  );
}

/** A kind's label over its entries. */
export function ChangelogKindHeading({
  kind,
}: {
  kind: ChangelogKind;
}): React.JSX.Element {
  return (
    <h4 className="flex items-center">
      <ChangelogKindTag kind={kind} />
    </h4>
  );
}

/**
 * One entry of a kind's list: its line, its description under it when it has
 * one, and an optional `trailing` node at the line's right edge, such as its
 * release. A quiet marker is a plain dot, for a page whose kinds are already
 * named by their labels; `none` draws no dot at all (the after-update dialog).
 */
export function ChangelogEntryLine({
  kind,
  entry,
  marker = 'kind',
  className,
  trailing,
}: {
  kind: ChangelogKind;
  entry: ChangelogEntry;
  marker?: 'kind' | 'quiet' | 'none';
  className?: string;
  trailing?: React.ReactNode;
}): React.JSX.Element {
  return (
    <li
      className={cn(
        'flex gap-2.5 text-sm leading-relaxed text-foreground/90',
        className,
      )}>
      {marker === 'none' ? null : (
        <span
          aria-hidden="true"
          data-slot="changelog-entry-marker"
          className={markerVariants({
            kind: marker === 'quiet' ? 'quiet' : kind,
          })}
        />
      )}
      <span className="min-w-0 flex-1">
        <ChangelogEntryText text={entry.text} />
        {entry.description === undefined ? null : (
          <span
            data-slot="changelog-entry-description"
            className="mt-1 block text-muted-foreground">
            <ChangelogEntryText text={entry.description} />
          </span>
        )}
      </span>
      {trailing}
    </li>
  );
}

/** The DOM id a release's section carries, so a version can be jumped to. */
export function releaseAnchorId(version: string | null): string {
  return 'release-' + (version ?? 'unreleased');
}

/**
 * One version of the changelog as a section of the page: its number and date,
 * then each kind of change with its entries. The rule above it, when there is
 * one, is drawn by the page that lists the versions.
 */
export function ChangelogVersion({
  release,
  current = false,
  ruled = false,
  heading,
  subheading,
  className,
}: {
  release: ChangelogRelease;
  /** Stands for the version number in the header (a beta block's "Beta <version>"). */
  heading?: string;
  /** One line under the header. */
  subheading?: string;
  /** The release this app is running, marked so the reader can find it. */
  current?: boolean;
  /** Draws the hairline above the version. */
  ruled?: boolean;
  className?: string;
}): React.JSX.Element {
  return (
    <article
      id={releaseAnchorId(release.version)}
      data-slot="changelog-release"
      aria-label={
        release.version === null
          ? 'Not released yet'
          : 'Version ' + release.version
      }
      className={cn(
        'flex scroll-mt-4 flex-col gap-[4px] py-[14px] first:pt-0',
        ruled && 'border-t border-border',
        className,
      )}>
      <header className="flex flex-wrap items-baseline gap-x-[10px] gap-y-[2px]">
        <h3 className="text-[15px] leading-[1.4] font-semibold tabular-nums">
          {heading ?? release.version ?? 'Not released yet'}
        </h3>
        {current ? (
          <span className="text-[12px] text-hint">this app</span>
        ) : null}
        {release.date === null ? null : (
          <time
            dateTime={release.date}
            className="ml-auto text-[12px] whitespace-nowrap text-hint">
            {formatReleaseDate(release.date)}
          </time>
        )}
      </header>
      {subheading === undefined ? null : (
        <p className="m-0 text-[12px] text-hint">{subheading}</p>
      )}
      {release.notes === undefined ? null : (
        <ReleaseNote
          markdown={release.notes}
          images={release.noteImages ?? []}
          className="pt-[6px] pb-[4px]"
        />
      )}
      {release.sections.map((section) => (
        <section
          key={section.kind}
          data-kind={section.kind}
          className="flex flex-col gap-[4px] pt-[6px]">
          <ChangelogKindHeading kind={section.kind} />
          <ul className={cn(ENTRY_LIST_CLASS, 'mt-[2px]')}>
            {section.entries.map((entry, index) => (
              <ChangelogEntryLine
                key={index}
                kind={section.kind}
                entry={entry}
                marker="quiet"
                className="text-[13px] leading-[1.55]"
              />
            ))}
          </ul>
        </section>
      ))}
    </article>
  );
}
