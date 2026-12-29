import type React from 'react';

import {
  type ChangelogRelease,
  releaseHighlight,
} from '../../shared/changelog';
import { isTrustedImage, trustedImages } from '../chats/markdown-content';
import { ReleaseNote } from '../components/release-note';
import { Button } from '../components/ui/button';
import { Dialog } from '../components/ui/dialog';
import { ZoomableImage } from '../components/ui/image-viewer';
import { plural } from '../plural';

/**
 * What an update brought, opened once after it: the first highlight of the
 * newest release note with its picture, and the way to every change in
 * Settings → What's new. Closing it, by either button, Escape or the backdrop,
 * marks the running version as seen.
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
  /** How many changes came since the version the profile last saw. */
  changes: number;
  current: string;
  onClose: () => void;
  onOpenFullChangelog: () => void;
}): React.JSX.Element | null {
  const highlight = releaseHighlight(releases);
  const picture = highlight?.picture ?? null;
  const pictured =
    picture !== null &&
    isTrustedImage(
      trustedImages(releases.flatMap((release) => release.noteImages ?? [])),
      picture.src,
    );
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={`What’s new in ${current}`}
      flush
      className="max-w-[500px]">
      <div data-slot="whats-new" className="flex flex-col">
        {highlight === null ? null : (
          <article className="flex flex-col gap-[6px] px-[18px] pt-[16px] pb-[18px]">
            {pictured ? (
              <ZoomableImage
                src={picture.src}
                alt={picture.alt}
                title={picture.alt}
                className="mb-[10px] flex w-full justify-center overflow-hidden rounded-lg bg-accent"
                imgClassName="max-h-[260px] max-w-full object-contain"
                imgSlot="whats-new-picture"
              />
            ) : null}
            <h3 className="m-0 text-[15px] leading-[1.35] font-semibold max-sm:text-[17px]">
              {highlight.title}
            </h3>
            {highlight.text === '' ? null : (
              <ReleaseNote
                markdown={highlight.text}
                images={[]}
                className="text-[13px] leading-[1.5] text-muted-foreground max-sm:text-[15px]"
              />
            )}
          </article>
        )}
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
