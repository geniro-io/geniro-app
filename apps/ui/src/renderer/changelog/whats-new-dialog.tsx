import type React from 'react';
import { useRef } from 'react';

import {
  type ChangelogRelease,
  type ReleaseHighlight,
  type ReleaseNews,
  releaseNews,
} from '../../shared/changelog';
import { isTrustedImage, trustedImages } from '../chats/markdown-content';
import {
  ChangelogEntryLine,
  formatReleaseDate,
} from '../components/changelog-release';
import { ReleaseNote } from '../components/release-note';
import { Button } from '../components/ui/button';
import { Dialog } from '../components/ui/dialog';
import { ZoomableImage } from '../components/ui/image-viewer';
import { plural } from '../plural';

/** How many small changes stand for an update that has no highlight; the button leads to the rest. */
const SMALL_CHANGES_SHOWN = 5;

function Highlight({
  highlight: { title, text, picture },
  trusted,
}: {
  highlight: ReleaseHighlight;
  trusted: ReadonlySet<string>;
}): React.JSX.Element {
  return (
    <article className="flex flex-col gap-[6px]">
      {picture !== null && isTrustedImage(trusted, picture.src) ? (
        <ZoomableImage
          src={picture.src}
          alt={picture.alt}
          title={picture.alt}
          className="focus-outline-inset mb-[10px] block aspect-[16/10] w-full overflow-hidden rounded-lg border border-border bg-accent"
          imgClassName="size-full object-contain"
          imgSlot="whats-new-picture"
        />
      ) : null}
      <h3 className="m-0 text-[15px] leading-[1.35] font-semibold max-sm:text-[17px]">
        {title}
      </h3>
      {text === '' ? null : (
        <ReleaseNote
          markdown={text}
          images={[]}
          className="text-[13px] leading-[1.5] text-muted-foreground max-sm:text-[15px]"
        />
      )}
    </article>
  );
}

function VersionLine({
  version,
  date,
}: Pick<ReleaseNews, 'version' | 'date'>): React.JSX.Element {
  return (
    <header className="flex items-baseline justify-between gap-[8px] text-[12px] text-hint max-sm:text-[13px]">
      <span className="font-semibold tabular-nums">{version}</span>
      {date === null ? null : (
        <time dateTime={date}>{formatReleaseDate(date)}</time>
      )}
    </header>
  );
}

function SmallChanges({
  releases,
}: {
  releases: readonly ChangelogRelease[];
}): React.JSX.Element {
  return (
    <ul className="m-0 flex list-none flex-col gap-[12px] p-0">
      {releases
        .flatMap(({ sections }) => sections)
        .flatMap(({ kind, entries }) =>
          entries.map((entry) => ({ kind, entry })),
        )
        .slice(0, SMALL_CHANGES_SHOWN)
        .map(({ kind, entry }, index) => (
          <ChangelogEntryLine
            key={index}
            kind={kind}
            entry={entry}
            marker="none"
            className="text-[13px] leading-[1.5] max-sm:text-[15px]"
          />
        ))}
    </ul>
  );
}

/**
 * What an update brought, opened once after it: every highlight of every
 * release since the last one seen, in full with its picture, newest first, and
 * the way to every change in Settings → What's new. Releases without a
 * highlight are listed only when no other release has one. Closing it, by
 * either button, Escape or the backdrop, marks the running version as seen.
 */
export function WhatsNewDialog({
  open,
  releases,
  changes,
  current,
  onClose,
  onOpenFullChangelog,
}: {
  open: boolean;
  /** Newest first. */
  releases: readonly ChangelogRelease[];
  /** How many changes these releases carry. */
  changes: number;
  current: string;
  onClose: () => void;
  onOpenFullChangelog: () => void;
}): React.JSX.Element | null {
  const content = useRef<HTMLDivElement>(null);
  const news = releaseNews(releases);
  const trusted = trustedImages(
    releases.flatMap((release) => release.noteImages ?? []),
  );
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={`What’s new in ${current}`}
      flush
      initialFocus={content}
      className="max-w-[500px]">
      <div
        ref={content}
        tabIndex={-1}
        data-slot="whats-new"
        className="flex flex-col outline-none">
        <div className="flex flex-col gap-[48px] px-[18px] pt-[16px] pb-[24px]">
          {news.length === 0 ? <SmallChanges releases={releases} /> : null}
          {news.map(({ version, date, highlights }) => (
            <section key={version} className="flex flex-col gap-[24px]">
              {news.length > 1 ? (
                <VersionLine version={version} date={date} />
              ) : null}
              {highlights.map((highlight) => (
                <Highlight
                  key={highlight.title}
                  highlight={highlight}
                  trusted={trusted}
                />
              ))}
            </section>
          ))}
        </div>
        <div className="sticky bottom-0 z-[1] flex items-center justify-between gap-[8px] rounded-b-dialog border-t border-border bg-background px-[18px] py-[12px] max-sm:flex-col-reverse max-sm:gap-[4px]">
          <Button
            variant="ghost"
            className="-ml-[8px] max-sm:ml-0 max-sm:h-touch max-sm:w-full max-sm:text-[15px]"
            title="Open every change in Settings, with search and the earlier versions"
            onClick={onOpenFullChangelog}>
            All {plural(changes, 'change')}
          </Button>
          <Button
            className="max-sm:h-touch max-sm:w-full max-sm:rounded-[11px] max-sm:text-[15px]"
            onClick={onClose}>
            Got it
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
