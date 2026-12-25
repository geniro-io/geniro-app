import { useEffect, useRef } from 'react';

import { UNSAVED_EDIT_NAME_MAX } from '../shared/contracts';
import { reportRendererIssue } from './debug/report-ui-errors';
import { clipNoticeText } from './notifications/run-notifications';

/** One autosaved document, as whatever is about to take the page down asks about it. */
export interface EditedDocument {
  /** What the document is, as the question over its unsaved edits names it. */
  name: string;
  /** Hands typed text to the document. */
  commit: () => void;
  /** Whether the document differs from what is on disk. */
  unsaved: () => boolean;
  /** Writes the document now; the write may be held back or refused. */
  flush: () => Promise<boolean>;
}

const open = new Set<{ readonly current: EditedDocument }>();

/**
 * Keeps a document's edits through whatever ends the page. A quit or a reload of
 * the Mac's window asks {@link answerSaveEdits}; a browser tab writes as it is
 * hidden, and asks before it closes over edits that are not on disk.
 */
export function useUnsavedEdits(edited: EditedDocument): void {
  const latest = useRef(edited);
  latest.current = edited;
  useEffect(() => {
    open.add(latest);
    const onHide = (): void => {
      if (document.visibilityState === 'hidden') {
        void latest.current.flush();
      }
    };
    const onPageHide = (): void => void latest.current.flush();
    const onBeforeUnload = (event: BeforeUnloadEvent): void => {
      latest.current.commit();
      if (latest.current.unsaved()) {
        void latest.current.flush();
        event.preventDefault();
      }
    };
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      open.delete(latest);
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('beforeunload', onBeforeUnload);
    };
  }, []);
}

/** Writes every open document, then tells main which of them are still not on disk (`main/unsaved-edits.ts`). */
export function answerSaveEdits(requestId: string): void {
  const edited = [...open];
  void Promise.allSettled(edited.map(({ current }) => current.flush()))
    .then(() =>
      window.geniro.editsSaved(
        requestId,
        edited
          .filter(({ current }) => current.unsaved())
          .map(({ current }) =>
            clipNoticeText(current.name, UNSAVED_EDIT_NAME_MAX),
          ),
      ),
    )
    .catch((error: unknown) => {
      reportRendererIssue('could not answer an ask to save edits', {
        error: error instanceof Error ? error.message : String(error),
      });
    });
}
