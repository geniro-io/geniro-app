import { useContext, useEffect, useState } from 'react';

import { useCardLayout } from '../components/transcript-card';
import { cn } from '../components/ui/utils';
import type { PublishedArtifact } from './published-artifact';
import { QuestionAttachments } from './question-attachments';
import type { QuestionAttachmentSet } from './question-attachments-payload';
import { ThreadContextReaderContext } from './thread-question-context';

/** The gallery's pages: one row each, the page's icon and title cut with an ellipsis. */
const GALLERY_ROWS_CLASS =
  '[&_[data-slot=question-attachments]]:flex-col [&_[data-slot=question-attachments]]:flex-nowrap [&_[data-slot=question-attachments]]:items-stretch [&_[data-slot=question-attachment-chip]]:w-full [&_[data-slot=question-attachment-chip]]:justify-start [&_[data-slot=question-attachment-chip]]:rounded-md [&_[data-slot=question-attachment-chip]]:text-[13px]';

/** A finished thread's published pages as a set its card draws as chips, newest listing order kept. */
function donePagesSetOf(
  pages: readonly PublishedArtifact[],
): QuestionAttachmentSet {
  return {
    attachments: pages.map((page) => ({
      kind: 'artifact',
      artifactId: page.artifactId,
      title: page.title,
      version: page.version,
    })),
  };
}

/**
 * The pages a finished thread published, as chips that open each one — read
 * from the thread's own listing, so the card shows what the thread made
 * without opening its chat. The listing is read for the finish `finishedAt`
 * names, so a thread that published pages after an earlier finish shows them.
 * Draws nothing while the listing is read, when it cannot be, or when the
 * thread published none.
 */
export function ThreadDonePages({
  runId,
  finishedAt,
}: {
  runId: string;
  finishedAt: string | null;
}): React.JSX.Element | null {
  const reader = useContext(ThreadContextReaderContext);
  const gallery = useCardLayout() === 'gallery';
  const [read, setRead] = useState<{
    runId: string;
    pages: readonly PublishedArtifact[];
  } | null>(null);
  useEffect(() => {
    if (reader === null) {
      return undefined;
    }
    let live = true;
    reader.artifacts(runId, [], finishedAt ?? undefined).then(
      (pages) => {
        if (live) {
          setRead({ runId, pages });
        }
      },
      () => {
        if (live) {
          setRead({ runId, pages: [] });
        }
      },
    );
    return () => {
      live = false;
    };
  }, [reader, runId, finishedAt]);
  if (read === null || read.runId !== runId || read.pages.length === 0) {
    return null;
  }
  return (
    <div
      data-slot="thread-done-pages"
      className={cn('min-w-0', gallery && GALLERY_ROWS_CLASS)}>
      <QuestionAttachments
        threadRunId={runId}
        set={donePagesSetOf(read.pages)}
        variant="chips"
      />
    </div>
  );
}
