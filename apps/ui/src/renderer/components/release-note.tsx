import type React from 'react';
import { useMemo, useState } from 'react';

import type { ChangelogKind, ChangelogSection } from '../../shared/changelog';
import {
  isTrustedImage,
  MarkdownContent,
  type MarkdownImageRenderer,
  trustedImages,
} from '../chats/markdown-content';
import {
  ChangelogEntryLine,
  ChangelogKindTag,
  ENTRY_LIST_CLASS,
} from './changelog-release';
import { Expand } from './ui/expand';
import { FoldChevron } from './ui/fold-chevron';
import { ZoomableImage } from './ui/image-viewer';
import { rowVariants } from './ui/row';
import { cn } from './ui/utils';
import { useLatestCallback } from './use-latest-callback';

/**
 * A stable release's hand-written note: markdown, with the pictures the build
 * bundled beside it. A picture the bundle did not carry is never fetched; its
 * caption stands in its place.
 */
export function ReleaseNote({
  markdown,
  images,
  className,
}: {
  markdown: string;
  /** The URLs the bundle gave this note's pictures; any other source is refused. */
  images: readonly string[];
  className?: string;
}): React.JSX.Element {
  const trusted = useMemo(() => trustedImages(images), [images]);
  const image = useLatestCallback<MarkdownImageRenderer>(
    ({ src, alt }) =>
      isTrustedImage(trusted, src) ? (
        <ZoomableImage
          src={src}
          alt={alt}
          title={alt}
          className="my-[8px] block max-w-full"
          imgClassName="max-h-[420px] max-w-full rounded-lg border border-border"
          imgSlot="release-note-image"
        />
      ) : (
        <span data-slot="release-note-missing-image" className="text-hint">
          {alt}
        </span>
      ),
    [trusted],
  );
  return (
    <div data-slot="release-note" className={className}>
      <MarkdownContent content={markdown} image={image} trusted={trusted} />
    </div>
  );
}

/**
 * "All changes in <version>": each kind of change folded to its label and
 * count, opening to its lines and their descriptions. Internal changes are left
 * out, as everywhere a reader is shown changes.
 */
export function ReleaseChanges({
  version,
  sections,
  className,
}: {
  version: string | null;
  sections: readonly ChangelogSection[];
  className?: string;
}): React.JSX.Element | null {
  const shown = sections.filter((section) => section.kind !== 'internal');
  const [open, setOpen] = useState<ReadonlySet<ChangelogKind>>(new Set());
  if (shown.length === 0) {
    return null;
  }
  return (
    <section
      data-slot="release-changes"
      className={cn('flex flex-col gap-[2px]', className)}>
      <h4 className="type-group-title m-0 pb-[4px]">
        {version === null ? 'All changes' : `All changes in ${version}`}
      </h4>
      {shown.map((section) => {
        const isOpen = open.has(section.kind);
        const id = `release-changes-${version ?? 'unreleased'}-${section.kind}`;
        return (
          <div key={section.kind} data-kind={section.kind}>
            <button
              type="button"
              aria-expanded={isOpen}
              aria-controls={id}
              title={isOpen ? 'Hide these changes' : 'Show these changes'}
              onClick={() =>
                setOpen((prev) => {
                  const next = new Set(prev);
                  if (isOpen) {
                    next.delete(section.kind);
                  } else {
                    next.add(section.kind);
                  }
                  return next;
                })
              }
              className={cn(
                rowVariants({ gap: 2 }),
                'h-[32px] w-full rounded-lg px-[4px] text-left transition-colors focus-outline is-hover:bg-accent',
              )}>
              <FoldChevron open={isOpen} className="size-[14px] text-hint" />
              <ChangelogKindTag kind={section.kind} />
              <span
                data-slot="release-changes-count"
                className="text-[12px] text-hint tabular-nums">
                {section.entries.length}
              </span>
            </button>
            <Expand open={isOpen} id={id}>
              <ul
                className={cn(
                  ENTRY_LIST_CLASS,
                  'pt-[4px] pb-[10px] pl-[26px]',
                )}>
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
            </Expand>
          </div>
        );
      })}
    </section>
  );
}
