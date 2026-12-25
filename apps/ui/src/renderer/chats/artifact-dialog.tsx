import { PanelTop } from 'lucide-react';
import { useContext, useEffect, useMemo, useState } from 'react';

import { ErrorBanner } from '../components/error-banner';
import { Button } from '../components/ui/button';
import { Dialog, VIEWER_HEADER_BUTTON_CLASS } from '../components/ui/dialog';
import {
  FOCUSABLE_SELECTOR,
  TAB_PASSES_THROUGH,
} from '../components/ui/focus-trap';
import { ArtifactFrame } from './artifact-frame';
import { ArtifactSaveButton, type ArtifactSaver } from './artifact-save';
import { ArtifactShareButton } from './artifact-share';
import { BrowserPaneContext } from './browser/browser-pane-context';
import {
  ArtifactAnswersContext,
  type PublishedArtifact,
  updatedText,
} from './published-artifact';

/**
 * One published artifact, full-screen.
 *
 * Built on the app's ONE `Dialog` — Escape, the backdrop, the focus trap and
 * the corner ✕ are all that component's. Its full-screen mode removes the
 * card's size limits and padding so the page reaches every window edge below
 * the header.
 *
 * The header holds the page's title, its version, Share and Save (the card's
 * saver, so a press here and on the card is one act), each in the corner ✕'s
 * size; a failed save is said under the header, with Try again. Under the page a footer
 * states what the page holds, the answers saved on it, read from the same
 * store the frame writes to, and when this version was published.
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
  saver = null,
}: {
  artifact: PublishedArtifact | null;
  open: boolean;
  onClose: () => void;
  /**
   * The card's saver: its Save stands in the header beside the ✕, and the
   * card's own control is the same act on the same document.
   */
  saver?: ArtifactSaver | null;
}): React.JSX.Element | null {
  const answers = useContext(ArtifactAnswersContext);
  const owner = useMemo(() => Symbol('artifact-dialog'), []);
  const artifactId = artifact?.artifactId ?? null;
  const [saved, setSaved] = useState<number | null>(null);
  useEffect(() => {
    setSaved(null);
    if (!open || answers === null || artifactId === null) {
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
  }, [open, answers, artifactId, owner]);

  if (artifact === null) {
    return null;
  }

  const updated = updatedText(artifact);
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
          <span className="ml-auto flex shrink-0 items-center">
            <ArtifactShareButton
              artifact={artifact}
              className={VIEWER_HEADER_BUTTON_CLASS}
            />
            {saver === null ? null : (
              <ArtifactSaveButton
                artifact={artifact}
                saver={saver}
                className={VIEWER_HEADER_BUTTON_CLASS}
              />
            )}
          </span>
        </div>
      }>
      <div className="flex h-full min-h-0 flex-col">
        {saver?.failure ? (
          <ErrorBanner
            data-slot="artifact-save-failure"
            className="shrink-0 rounded-none border-x-0 border-t-0"
            message={saver.failure.message}
            detail={saver.failure.detail}
            action={
              <Button
                type="button"
                size="sm"
                variant="outline"
                busy={saver.savingFrom === 'retry'}
                disabled={saver.savingFrom === 'save'}
                onClick={() => saver.save(artifact, 'retry')}>
                Try again
              </Button>
            }
            onDismiss={saver.dismiss}
          />
        ) : null}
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
            full={updated ?? 'Updated time is not recorded for this page'}
            short={updated ?? 'Update time not recorded'}
          />
        </footer>
        <PageEnd />
      </div>
    </Dialog>
  );
}

/**
 * The dialog's last tab stop. Its trap turns back at the last one, which was
 * before the page, and hears no key pressed inside the page: Tab out of the
 * page lands here and goes to the header; Shift+Tab from the header passes
 * through here to the page's own last stop.
 */
function PageEnd() {
  return (
    <span
      data-slot="artifact-page-end"
      {...{ [TAB_PASSES_THROUGH]: '' }}
      tabIndex={0}
      aria-hidden
      className="sr-only"
      onFocus={(event) => {
        const card = event.currentTarget.closest('[role="dialog"]');
        const first = card?.querySelector<HTMLElement>(FOCUSABLE_SELECTOR);
        if (event.relatedTarget !== first && event.relatedTarget !== card) {
          first?.focus();
        }
      }}
    />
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
