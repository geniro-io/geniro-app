import { ArrowRight } from 'lucide-react';
import type React from 'react';

import type { ChangelogRelease } from '../../shared/changelog';
import { ChangelogDigest } from '../components/changelog-digest';
import { Button } from '../components/ui/button';
import { Dialog } from '../components/ui/dialog';

/**
 * What changed since the version this profile last saw, opened once after an
 * update: a centred 680px dialog with the version range on top, then every
 * change in it, newest first. The range and the buttons stay in view while the
 * changes scroll between them. Closing it, by either button, Escape or the
 * backdrop, marks the running version as seen.
 */
export function WhatsNewDialog({
  open,
  releases,
  since,
  current,
  onClose,
  onOpenFullChangelog,
}: {
  open: boolean;
  releases: readonly ChangelogRelease[];
  /** The version the profile last saw; null when it had none. */
  since: string | null;
  current: string;
  onClose: () => void;
  onOpenFullChangelog: () => void;
}): React.JSX.Element | null {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="What’s new in Geniro"
      viewer
      flush
      className="max-w-[680px]">
      <div data-slot="whats-new" className="flex flex-col">
        <header
          data-slot="whats-new-range"
          className="sticky top-0 z-[1] flex flex-col gap-[4px] border-b border-border bg-background px-[20px] py-[16px]">
          <p className="m-0 flex flex-wrap items-center gap-x-[10px] text-[24px] font-semibold tabular-nums">
            {since === null ? null : (
              <>
                <span className="text-muted-foreground">{since}</span>
                <ArrowRight
                  aria-label="to"
                  className="size-[20px] text-muted-foreground"
                />
              </>
            )}
            <span>{current}</span>
          </p>
          <p className="m-0 text-[13px] text-muted-foreground">
            {since === null
              ? 'What changed in this version.'
              : `You updated from ${since} to ${current}. Every change in between, newest first.`}
          </p>
        </header>
        <div data-slot="whats-new-body" className="px-[20px] py-[16px]">
          <ChangelogDigest releases={releases} />
        </div>
        <div className="sticky bottom-0 z-[1] flex justify-end gap-[8px] border-t border-border bg-background px-[20px] py-[12px]">
          <Button
            variant="ghost"
            title="Open the whole changelog in Settings, with search and every earlier version"
            onClick={onOpenFullChangelog}>
            Full changelog
          </Button>
          <Button title="Close and keep working" onClick={onClose}>
            Got it
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
