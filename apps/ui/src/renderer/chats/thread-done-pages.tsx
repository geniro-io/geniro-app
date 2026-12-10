import { useContext, useEffect, useState } from 'react';

import type { PublishedArtifact } from './published-artifact';
import { QuestionAttachments } from './question-attachments';
import type { QuestionAttachmentSet } from './question-attachments-payload';
import { ThreadContextReaderContext } from './thread-question-context';

/** A finished thread's published pages as a set its card draws as compact cards, newest listing order kept. */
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
 * The pages a finished thread published, newest first, read from the thread's
 * own listing for the finish `finishedAt` names, so a thread that published
 * pages after an earlier finish shows them. Null while the listing is read;
 * none when it cannot be or the view has no reader.
 */
export function useThreadDonePages(
  runId: string,
  finishedAt: string | null,
): readonly PublishedArtifact[] | null {
  const reader = useContext(ThreadContextReaderContext);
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
  if (reader === null) {
    return [];
  }
  return read === null || read.runId !== runId ? null : read.pages;
}

/**
 * The pages a finished thread published, as compact cards that open each one — so the
 * card shows what the thread made without opening its chat. Draws nothing
 * while the listing is read, when it cannot be, or when the thread published
 * none.
 */
export function ThreadDonePages({
  runId,
  finishedAt,
}: {
  runId: string;
  finishedAt: string | null;
}): React.JSX.Element | null {
  const pages = useThreadDonePages(runId, finishedAt);
  if (pages === null || pages.length === 0) {
    return null;
  }
  return (
    <div data-slot="thread-done-pages" className="min-w-0">
      <QuestionAttachments
        threadRunId={runId}
        set={donePagesSetOf(pages)}
        variant="compact"
      />
    </div>
  );
}
