import { useEffect, useRef, useState } from 'react';

import type { OpenRunPart } from './use-open-run';
import type { ReaderPlacePart } from './use-reader-place';
import type { ThreadOpeningPart } from './use-thread-opening';
import type { TranscriptEntriesPart } from './use-transcript-entries';
import type { TranscriptScrollPart } from './use-transcript-scroll';

/** Reads more pages until the transcript fills its pane. */
export function useWindowFill({
  place,
  openRun,
  transcriptScroll,
  threadOpen,
  entries,
}: {
  place: ReaderPlacePart;
  openRun: OpenRunPart;
  transcriptScroll: TranscriptScrollPart;
  threadOpen: ThreadOpeningPart;
  entries: TranscriptEntriesPart;
}) {
  const { transcriptEndRef } = place;
  const { hasOlder, loadingOlder, activeRunId, awayFromTail, readOn } = openRun;
  const { pageOlder } = transcriptScroll;
  const { threadOpening } = threadOpen;
  const { transcriptEntries } = entries;

  /**
   * Keep paging while what is loaded does not FILL the pane.
   *
   * Scrolling is the pager's trigger, and a transcript shorter than its pane
   * has no scroll to give — so it never asked. That is not an edge case on a
   * team run: every row a callee streams folds into ONE call card, so the
   * newest 1,000 items routinely render as a single row. REPORTED as "it cannot
   * load messages" over exactly that — "Scroll up for earlier messages" above
   * one card and a pane of nothing. Re-checked on every render of the entries,
   * since a page that also folds into that card leaves the pane just as short.
   *
   * A page that fails or adds nothing stops it for this run: without that a
   * daemon refusing the read would be asked again on every streamed token.
   * The notice's button is still there to try again.
   */
  const fillStoppedRef = useRef<string | null>(null);
  useEffect(() => {
    const scroller = transcriptEndRef.current?.parentElement;
    if (
      !scroller ||
      threadOpening ||
      !hasOlder ||
      loadingOlder ||
      activeRunId === null ||
      fillStoppedRef.current === activeRunId ||
      // jsdom, and a pane not laid out yet: nothing measured is not "short".
      scroller.clientHeight === 0 ||
      scroller.scrollHeight - scroller.clientHeight > scroller.clientHeight / 2
    ) {
      return;
    }
    const runId = activeRunId;
    void pageOlder(scroller).then((grew) => {
      if (!grew) {
        fillStoppedRef.current = runId;
      }
    });
  }, [
    transcriptEntries,
    threadOpening,
    hasOlder,
    loadingOlder,
    activeRunId,
    pageOlder,
  ]);
  /**
   * The same, FORWARD, for a window a jump left the reader in.
   *
   * Scrolling down is what asks for the next page, and a window whose rows fold
   * into a few call cards has no scroll to give — measured on the reported
   * team: the thousand rows after its first message drew ELEVEN entries,
   * shorter than the pane, so the rest of the conversation could not be
   * reached by scrolling at all. Keeps reading until the pane has something
   * below the fold or the window reaches the tail (which ends the away state
   * and with it this effect); a page that adds nothing stops it for the run.
   */
  const fillNewerStoppedRef = useRef<string | null>(null);
  const fillNewerInFlightRef = useRef(false);
  // Re-runs the effect once a page has landed: the rows it brought commit while
  // the in-flight flag is still up, so their own render cannot ask again.
  const [fillNewerTick, setFillNewerTick] = useState(0);
  // Each jump is a fresh window: a stop recorded against an earlier one in the
  // same thread must not keep this one from filling.
  useEffect(() => {
    if (!awayFromTail) {
      return;
    }
    fillNewerStoppedRef.current = null;
    // A reader a reconnect left at the window's end has no scroll to ask with.
    const scroller = transcriptEndRef.current?.parentElement;
    if (
      scroller &&
      scroller.clientHeight > 0 &&
      scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight <=
        scroller.clientHeight / 2
    ) {
      void readOn();
    }
  }, [awayFromTail, readOn]);
  useEffect(() => {
    const scroller = transcriptEndRef.current?.parentElement;
    if (
      !scroller ||
      threadOpening ||
      !awayFromTail ||
      activeRunId === null ||
      fillNewerInFlightRef.current ||
      fillNewerStoppedRef.current === activeRunId ||
      scroller.clientHeight === 0 ||
      scroller.scrollHeight - scroller.clientHeight > scroller.clientHeight / 2
    ) {
      return;
    }
    const runId = activeRunId;
    fillNewerInFlightRef.current = true;
    void readOn()
      .then((grew) => {
        if (!grew) {
          fillNewerStoppedRef.current = runId;
        }
      })
      .finally(() => {
        fillNewerInFlightRef.current = false;
        setFillNewerTick((tickRef) => tickRef + 1);
      });
  }, [
    transcriptEntries,
    threadOpening,
    awayFromTail,
    activeRunId,
    readOn,
    fillNewerTick,
  ]);
}
