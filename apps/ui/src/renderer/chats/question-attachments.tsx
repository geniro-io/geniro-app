import { FileText, FileX } from 'lucide-react';
import { useContext, useEffect, useState } from 'react';

import { Chip } from '../components/ui/chip';
import { ArtifactCard } from './artifact-block';
import { ArtifactDialog } from './artifact-dialog';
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

function PageGone({
  title,
  version,
}: {
  title: string;
  version: number;
}): React.JSX.Element {
  return (
    <div
      data-slot="question-attachment-unavailable"
      className="flex min-w-0 items-start gap-[8px] rounded-lg bg-accent px-[10px] py-[7px] text-[12px] text-muted-foreground">
      <FileX aria-hidden="true" className="mt-px size-[14px] shrink-0" />
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="flex min-w-0 items-baseline gap-[6px]">
          <span className="truncate font-medium text-foreground" title={title}>
            {title}
          </span>
          <PageVersion version={version} />
        </span>
        <span>{PAGE_UNAVAILABLE_TEXT}</span>
      </span>
    </div>
  );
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
    return <PageGone title={attachment.title} version={attachment.version} />;
  }
  return <ArtifactCard artifact={page} labelledFullScreen />;
}

function PageVersion({ version }: { version: number }): React.JSX.Element {
  return (
    <span
      data-slot="question-attachment-version"
      className="shrink-0 text-muted-foreground type-figures">
      v{version}
    </span>
  );
}

function PageChip({
  attachment,
  pages,
}: {
  attachment: QuestionAttachment;
  pages: Pages;
}): React.JSX.Element {
  const page = pageOf(attachment, pages);
  const [viewing, setViewing] = useState(false);
  const gone = page === 'gone';
  const titled = `${attachment.title}, version ${attachment.version}`;
  const name = gone ? `${titled}, unavailable` : titled;
  return (
    <>
      <Chip asChild interactive tone={gone ? 'muted' : 'active'}>
        <button
          type="button"
          data-slot="question-attachment-chip"
          data-state={
            gone ? 'unavailable' : page === null ? 'loading' : 'available'
          }
          title={`${attachment.title} · v${attachment.version}`}
          aria-label={name}
          disabled={page === null || gone}
          onClick={() => setViewing(true)}
          className="max-w-full">
          <FileText aria-hidden="true" />
          <span className="min-w-0 truncate">{attachment.title}</span>
          <PageVersion version={attachment.version} />
        </button>
      </Chip>
      {page === null || gone ? null : (
        <ArtifactDialog
          artifact={page}
          open={viewing}
          onClose={() => setViewing(false)}
        />
      )}
    </>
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
  variant: 'preview' | 'chips';
}): React.JSX.Element {
  const pages = usePages(reader, threadRunId, set);
  if (variant === 'chips') {
    return (
      <div
        data-slot="question-attachments"
        data-variant="chips"
        className="flex min-w-0 flex-wrap items-center gap-1.5">
        {set.attachments.map((attachment) => (
          <PageChip
            key={attachment.artifactId}
            attachment={attachment}
            pages={pages}
          />
        ))}
      </div>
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

/**
 * The pages a question was asked about, drawn on its card; nothing when it was
 * asked about none.
 *
 * `preview` draws each page inline with its labelled full-screen button; `chips`
 * draws one chip per page and loads nothing but the thread's listing until a
 * chip is pressed, which then opens the page. A page the listing does not hold —
 * or a listing that cannot be read — is unavailable: a placeholder, or an
 * "unavailable" chip. Bound to the thread's run, as the reader's pages are.
 */
export function QuestionAttachments({
  threadRunId,
  set,
  variant,
}: {
  threadRunId: string;
  set: QuestionAttachmentSet;
  variant: 'preview' | 'chips';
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
