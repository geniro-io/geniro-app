import { useContext, useEffect, useState } from 'react';

import {
  ArtifactCard,
  LoadingArtifactCard,
  UnavailableArtifactCard,
} from './artifact-block';
import type { PublishedArtifact } from './published-artifact';
import type {
  QuestionAttachment,
  QuestionAttachmentSet,
} from './question-attachments-payload';
import {
  type ThreadContextReader,
  ThreadContextReaderContext,
} from './thread-question-context';
import { ThreadRunBindings } from './thread-run-bindings';

/** What a question card says of a page that is no longer there. */
export const PAGE_UNAVAILABLE_TEXT =
  'This page is no longer available — its chat was deleted or the page was removed. The question can still be answered.';

/** The thread's pages by id; null while its listing is read, 'failed' when it cannot be. */
type Pages = Map<string, PublishedArtifact> | 'failed' | null;

/** The page an attachment names: 'gone' when the listing does not hold it. */
type Page = PublishedArtifact | 'gone' | null;

/**
 * The thread's pages, read once per thread run. The listing carries each page's
 * key, which an attachment does not; a listing that cannot be read leaves every
 * page unavailable rather than failing the question.
 */
function usePages(
  reader: ThreadContextReader,
  threadRunId: string,
  set: QuestionAttachmentSet,
): Pages {
  const wantedKey = set.attachments
    .map((attachment) => `${attachment.artifactId}@${attachment.version}`)
    .join('\n');
  const [read, setRead] = useState<{
    reader: ThreadContextReader;
    threadRunId: string;
    pages: Map<string, PublishedArtifact> | 'failed';
  } | null>(null);
  useEffect(() => {
    let current = true;
    const settle = (pages: Map<string, PublishedArtifact> | 'failed') => {
      if (current) {
        setRead({ reader, threadRunId, pages });
      }
    };
    const wants =
      wantedKey === ''
        ? []
        : wantedKey.split('\n').map((entry) => {
            const at = entry.lastIndexOf('@');
            return {
              artifactId: entry.slice(0, at),
              version: Number(entry.slice(at + 1)),
            };
          });
    reader.artifacts(threadRunId, wants).then(
      (listed) =>
        settle(new Map(listed.map((page) => [page.artifactId, page]))),
      () => settle('failed'),
    );
    return () => {
      current = false;
    };
  }, [reader, threadRunId, wantedKey]);
  if (
    read === null ||
    read.reader !== reader ||
    read.threadRunId !== threadRunId
  ) {
    return null;
  }
  return read.pages;
}

function pageOf(attachment: QuestionAttachment, pages: Pages): Page {
  if (pages === null) {
    return null;
  }
  if (pages === 'failed') {
    return 'gone';
  }
  return pages.get(attachment.artifactId) ?? 'gone';
}

function PagePreview({
  attachment,
  pages,
}: {
  attachment: QuestionAttachment;
  pages: Pages;
}): React.JSX.Element {
  const page = pageOf(attachment, pages);
  if (page === null) {
    return (
      <p role="status" className="text-xs text-muted-foreground">
        Loading {attachment.title}…
      </p>
    );
  }
  if (page === 'gone') {
    return (
      <UnavailableArtifactCard
        title={attachment.title}
        version={attachment.version}
        note={PAGE_UNAVAILABLE_TEXT}
      />
    );
  }
  return <ArtifactCard artifact={page} labelledFullScreen />;
}

function PageCompactCard({
  attachment,
  pages,
}: {
  attachment: QuestionAttachment;
  pages: Pages;
}): React.JSX.Element {
  const page = pageOf(attachment, pages);
  return (
    <div
      data-slot="question-attachment"
      data-state={
        page === null
          ? 'loading'
          : page === 'gone'
            ? 'unavailable'
            : 'available'
      }
      className="min-w-0">
      {page === null ? (
        <LoadingArtifactCard
          title={attachment.title}
          version={attachment.version}
        />
      ) : page === 'gone' ? (
        <UnavailableArtifactCard
          title={attachment.title}
          version={attachment.version}
          note={PAGE_UNAVAILABLE_TEXT}
        />
      ) : (
        <ArtifactCard artifact={page} compact />
      )}
    </div>
  );
}

/**
 * The wrapping row a list of compact page cards sits in: each card as wide as
 * its content, and cut only when it would overrun the row.
 */
export function CompactPageRow({
  children,
}: {
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <div
      data-slot="question-attachments"
      data-variant="compact"
      className="flex w-full min-w-0 flex-wrap gap-[6px]">
      {children}
    </div>
  );
}

/**
 * A thread's pages as compact cards, in the order given. `markMain` tags the
 * first of several with Main. Draws nothing without the thread's reader.
 */
export function CompactPageList({
  threadRunId,
  pages,
  markMain = false,
}: {
  threadRunId: string;
  pages: readonly PublishedArtifact[];
  markMain?: boolean;
}): React.JSX.Element | null {
  const reader = useContext(ThreadContextReaderContext);
  if (reader === null || pages.length === 0) {
    return null;
  }
  return (
    <ThreadRunBindings reader={reader} threadRunId={threadRunId}>
      <CompactPageRow>
        {pages.map((page, index) => (
          <div key={page.artifactId} className="min-w-0">
            <ArtifactCard
              artifact={page}
              compact
              main={markMain && pages.length > 1 && index === 0}
            />
          </div>
        ))}
      </CompactPageRow>
    </ThreadRunBindings>
  );
}

function AttachmentList({
  reader,
  threadRunId,
  set,
  variant,
}: {
  reader: ThreadContextReader;
  threadRunId: string;
  set: QuestionAttachmentSet;
  variant: AttachmentsVariant;
}): React.JSX.Element {
  const pages = usePages(reader, threadRunId, set);
  if (variant === 'compact') {
    return (
      <CompactPageRow>
        {set.attachments.map((attachment) => (
          <PageCompactCard
            key={attachment.artifactId}
            attachment={attachment}
            pages={pages}
          />
        ))}
      </CompactPageRow>
    );
  }
  return (
    <div
      data-slot="question-attachments"
      data-variant="preview"
      className="flex min-w-0 flex-col gap-2">
      {set.attachments.map((attachment) => (
        <PagePreview
          key={attachment.artifactId}
          attachment={attachment}
          pages={pages}
        />
      ))}
    </div>
  );
}

/** How a question card draws its pages: framed inline, or as compact cards. */
export type AttachmentsVariant = 'preview' | 'compact';

/**
 * The pages a question was asked about, drawn on its card; nothing when it was
 * asked about none.
 *
 * `preview` draws each page inline with its labelled full-screen button;
 * `compact` draws one compact page card per page and loads nothing but the
 * thread's listing until a card is pressed, which then opens the page. A page
 * the listing does not hold — or a listing that cannot be read — is unavailable,
 * drawn in the same frame with its note. Bound to the thread's run, as the
 * reader's pages are.
 */
export function QuestionAttachments({
  threadRunId,
  set,
  variant,
}: {
  threadRunId: string;
  set: QuestionAttachmentSet;
  variant: AttachmentsVariant;
}): React.JSX.Element | null {
  const reader = useContext(ThreadContextReaderContext);
  if (reader === null || set.attachments.length === 0) {
    return null;
  }
  return (
    <ThreadRunBindings reader={reader} threadRunId={threadRunId}>
      <AttachmentList
        reader={reader}
        threadRunId={threadRunId}
        set={set}
        variant={variant}
      />
    </ThreadRunBindings>
  );
}
