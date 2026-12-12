import { PanelTop } from 'lucide-react';
import { useContext, useEffect, useMemo, useState } from 'react';

import { Dialog } from '../components/ui/dialog';
import { ArtifactFrame } from './artifact-frame';
import { ArtifactShareButton } from './artifact-share';
import { BrowserPaneContext } from './browser/browser-pane-context';
import {
  ArtifactAnswersContext,
  type PublishedArtifact,
} from './published-artifact';

/**
 * One published artifact, full-screen.
 *
 * Built on the app's ONE `Dialog` — Escape, the backdrop, the focus trap and
 * the corner ✕ are all that component's. Its full-screen mode removes the
 * card's size limits and padding so the page reaches every window edge below
 * the header.
 *
 * The header holds the page's title, its version, Share and the caller's
 * action (the save button, shared with the card). Under the page a footer
 * states what the page holds: the answers saved on it, read from the same
 * store the frame writes to. The row a page arrives on keeps no update time,
 * so the footer says that rather than showing one.
 *
 * It takes the dialog's scrolling-content escape hatch, which that component
 * documents: the ROOT goes `h-full` and the part that should move owns its own
 * overflow. Here nothing should move — the page inside the frame scrolls
 * itself, and a scrollbar on the body outside a frame that already has one is
 * the two-bars-side-by-side case the dialog's own notes describe. So the frame
 * FILLS instead of sizing to its content.
 */
export function ArtifactDialog({
  artifact,
  open,
  onClose,
  action,
}: {
  artifact: PublishedArtifact | null;
  open: boolean;
  onClose: () => void;
  /**
   * A control for the header, pushed to the far edge beside the ✕ — the save
   * button. The dialog's `title` slot is a full-width row precisely so a
   * caller can do this (see `Dialog`), and the control is passed IN rather
   * than built here because the press belongs to the CARD: it and the
   * transcript heading's button are one act on one document, sharing one
   * saver.
   */
  action?: React.ReactNode;
}): React.JSX.Element | null {
  const answers = useContext(ArtifactAnswersContext);
  const owner = useMemo(() => Symbol('artifact-dialog'), []);
  const artifactId = artifact?.artifactId ?? null;
  const [saved, setSaved] = useState<number | null>(null);
  useEffect(() => {
    setSaved(null);
    if (answers === null || artifactId === null) {
      return;
    }
    let live = true;
    const show = (values: Record<string, unknown>): void => {
      if (live) {
        setSaved(Object.keys(values).length);
      }
    };
    answers
      .read(artifactId)
      .then(show)
      .catch(() => undefined);
    const unsubscribe = answers.subscribe(artifactId, owner, show);
    return () => {
      live = false;
      unsubscribe();
    };
  }, [answers, artifactId, owner]);

  if (artifact === null) {
    return null;
  }

  const savedText =
    saved === 0
      ? 'No answers saved'
      : `${saved} ${saved === 1 ? 'answer' : 'answers'} saved`;
  const answersText: [full: string, short: string] =
    answers === null
      ? ['Answers are not available in this view', 'Answers not available here']
      : saved === null
        ? ['Reading answers…', 'Reading answers…']
        : [`${savedText} on the page`, savedText];

  return (
    <Dialog
      open={open}
      onClose={onClose}
      fullScreen
      title={
        <div className="flex min-w-0 items-center gap-2">
          <PanelTop
            className="size-[14px] shrink-0 text-muted-foreground"
            aria-hidden
          />
          <span
            className="min-w-0 truncate text-[14px] font-semibold"
            title={artifact.title}>
            {artifact.title}
          </span>
          {artifact.version > 1 && (
            <span
              className="shrink-0 text-[12px] text-muted-foreground"
              data-slot="artifact-version">
              v{artifact.version}
            </span>
          )}
          <span className="ml-auto flex shrink-0 items-center gap-1.5">
            <ArtifactShareButton artifact={artifact} />
            {action}
          </span>
        </div>
      }>
      <div className="flex h-full min-h-0 flex-col">
        <div className="min-h-0 flex-1">
          {/* The full-screen page hides the chat browser, so its links go to the system one. */}
          <BrowserPaneContext.Provider value={null}>
            <ArtifactFrame
              artifact={artifact}
              fill
              className="h-full rounded-none border-0"
            />
          </BrowserPaneContext.Provider>
        </div>
        <footer
          className="flex h-[36px] shrink-0 items-center justify-between gap-3 border-t border-border px-4 text-[12px] text-muted-foreground"
          data-slot="artifact-footer">
          <FooterNote full={answersText[0]} short={answersText[1]} />
          <FooterNote
            full="Updated time is not recorded for this page"
            short="Update time not recorded"
          />
        </footer>
      </div>
    </Dialog>
  );
}

/** One side of the footer: the full note, or its short form where a phone leaves room for one line only. */
function FooterNote({ full, short }: { full: string; short: string }) {
  return (
    <span className="min-w-0 truncate" title={full}>
      <span className="sm:hidden">{short}</span>
      <span className="max-sm:hidden">{full}</span>
    </span>
  );
}
