import { useContext, useEffect, useRef, useState } from 'react';

import { LoadFailed } from '../components/load-state';
import { ThreadActionButton } from '../components/thread-head';
import { FoldChevron } from '../components/ui/fold-chevron';
import { cn } from '../components/ui/utils';
import { useLatestCallback } from '../components/use-latest-callback';
import { MarkdownContent } from './markdown-content';
import { MarkdownImage } from './markdown-image';
import {
  type AttachmentsVariant,
  QuestionAttachments,
} from './question-attachments';
import type { QuestionAttachmentSet } from './question-attachments-payload';
import { CONTEXT_REGION_SLOT, useContextRoom } from './question-context-room';
import {
  type ThreadContextMessage,
  ThreadContextReaderContext,
} from './thread-question-context';
import { ThreadRunBindings } from './thread-run-bindings';
import { useThreadFlag } from './thread-ui-memory';

function messageLabel(role: ThreadContextMessage['role']): string {
  return role === 'user' ? 'Sent to the chat' : 'The agent';
}

type ContextState =
  | { kind: 'hidden' }
  | { kind: 'loading' }
  | { kind: 'shown'; messages: ThreadContextMessage[] }
  | { kind: 'failed' };

const PICTURE = /!\[([^\]]*)\]\(\s*<?([^)\s>]+)>?[^)]*\)/g;

/** A message's text without its pictures, and the pictures it names, in order. */
function splitPictures(text: string): {
  text: string;
  pictures: { alt: string; src: string }[];
} {
  const pictures = [...text.matchAll(PICTURE)].map((match) => ({
    alt: match[1] ?? '',
    src: match[2] ?? '',
  }));
  return { text: text.replace(PICTURE, '').trim(), pictures };
}

function ContextMessage({
  message,
  preview = false,
}: {
  message: ThreadContextMessage;
  preview?: boolean;
}): React.JSX.Element {
  if (preview) {
    const { text, pictures } = splitPictures(message.text);
    return (
      <div
        data-slot="thread-question-context-message"
        data-role={message.role}
        className="flex min-w-0 flex-col gap-1">
        <span className="text-[11px] font-medium text-muted-foreground">
          {messageLabel(message.role)}
        </span>
        {text === '' ? null : (
          <MarkdownContent
            content={text}
            className="line-clamp-3 text-xs max-sm:text-[13px]"
          />
        )}
        {pictures.length === 0 ? null : (
          <div
            data-slot="thread-question-context-pictures"
            className="flex flex-wrap items-start gap-1.5 [&_img]:max-h-[96px] [&_img]:w-auto [&_img]:rounded-md">
            {pictures.map((picture, index) => (
              <MarkdownImage
                key={`${index}-${picture.src}`}
                src={picture.src}
                alt={picture.alt}
              />
            ))}
          </div>
        )}
      </div>
    );
  }
  return (
    <div
      data-slot="thread-question-context-message"
      data-role={message.role}
      className="flex min-w-0 flex-col gap-0.5">
      <span className="text-[11px] font-medium text-muted-foreground">
        {messageLabel(message.role)}
      </span>
      <MarkdownContent content={message.text} className="text-xs" />
    </div>
  );
}

/** The messages before the question: the last one as a preview, or all of them. */
function ContextMessages({
  state,
  expanded,
  className,
}: {
  state: Exclude<ContextState, { kind: 'hidden' }>;
  expanded: boolean;
  className?: string;
}): React.JSX.Element {
  const messages = state.kind === 'shown' ? state.messages : [];
  const last = messages.at(-1);
  return (
    <div
      data-slot="thread-question-context"
      data-state={state.kind}
      data-expanded={expanded}
      className={cn(
        'flex min-h-[48px] w-full min-w-0 flex-col gap-[6px] overflow-y-auto border-l-2 border-border py-[1px] pl-[10px] text-[12.5px] text-muted-foreground',
        className,
      )}>
      {state.kind === 'loading' ? (
        <p role="status" className="text-xs text-muted-foreground">
          Reading the chat…
        </p>
      ) : state.kind === 'failed' ? (
        <LoadFailed layout="inline" what="the chat’s messages" />
      ) : last === undefined ? (
        <p className="text-xs text-muted-foreground">
          The chat said nothing before this question.
        </p>
      ) : expanded ? (
        <div
          data-slot="thread-question-context-messages"
          className="flex min-w-0 flex-col gap-2">
          {messages.map((message) => (
            <ContextMessage key={message.seq} message={message} />
          ))}
        </div>
      ) : (
        <ContextMessage message={last} preview />
      )}
    </div>
  );
}

/**
 * The messages a relayed question's thread sent right before it. Folded, the
 * last one shows as a short preview that fades out; open, every one shows in
 * full. A question no longer open starts with nothing read, and its toggle
 * reads them. Drawn wherever the question is answered: the manager chat's
 * card, the canvas popover and the Needs you gallery. Nothing is drawn where no
 * reader is provided.
 *
 * The pages the question was asked about are drawn above them, never folded with
 * the messages: exactly the `attachments` of its row, and none for a question
 * written before attachments existed. The pages are bound to the thread's run:
 * what the user picks on a page is kept for the thread, and no page is shared
 * from here. A question no longer open draws its attachments as chips, loading
 * no page until pressed.
 */
export function QuestionContextMessages({
  threadRunId,
  threadRequestId,
  attachments,
  attachmentsVariant = 'preview',
  folded = false,
}: {
  threadRunId: string;
  /** The question's request id; null reads the thread's newest messages. */
  threadRequestId: string | null;
  /** Undefined for a question written before attachments existed. */
  attachments?: QuestionAttachmentSet;
  attachmentsVariant?: AttachmentsVariant;
  /** Starts with nothing read until the toggle is pressed. */
  folded?: boolean;
}): React.JSX.Element | null {
  const readContext = useContext(ThreadContextReaderContext);
  const [context, setContext] = useState<ContextState>(
    folded ? { kind: 'hidden' } : { kind: 'loading' },
  );
  const [expanded, setExpanded] = useThreadFlag(
    `question-context:${threadRunId}:${threadRequestId ?? 'latest'}:open`,
    false,
  );
  const hiddenRef = useRef(folded);
  const reading = useRef(0);
  const load = useLatestCallback((): void => {
    if (readContext === null) {
      return;
    }
    hiddenRef.current = false;
    const read = (reading.current += 1);
    setContext({ kind: 'loading' });
    readContext.read(threadRunId, threadRequestId).then(
      (messages) => {
        if (reading.current === read) {
          setContext({ kind: 'shown', messages });
        }
      },
      () => {
        if (reading.current === read) {
          setContext({ kind: 'failed' });
        }
      },
    );
  }, [readContext, threadRunId, threadRequestId]);
  const [region, setRegion] = useState<HTMLDivElement | null>(null);
  useContextRoom(region, context, expanded, attachments);
  useEffect(() => {
    if (!hiddenRef.current) {
      load();
    }
    return () => {
      reading.current += 1;
    };
  }, [load]);
  if (readContext === null) {
    return null;
  }
  const hidden = context.kind === 'hidden';
  const open = !hidden && expanded;
  const toggle = (): void => {
    if (hidden) {
      setExpanded(true);
      load();
      return;
    }
    setExpanded(!expanded);
  };
  const more =
    hidden ||
    context.kind !== 'shown' ||
    context.messages.length > 1 ||
    expanded ||
    (context.messages[0]?.text.split('\n').length ?? 0) > 3 ||
    (context.messages[0]?.text.length ?? 0) > 240;
  return (
    <div
      ref={setRegion}
      data-slot={CONTEXT_REGION_SLOT}
      className={cn(
        'group/region -m-[3px] flex min-h-0 min-w-0 flex-col items-start gap-1.5 overflow-y-auto p-[3px] data-[away]:hidden',
        'max-sm:-mb-[16px] max-sm:pb-[16px]',
      )}>
      {/* In a card short of room its page cards and toggle share one row; a framed page shrinks and scrolls instead. */}
      <div
        className={cn(
          'contents',
          attachmentsVariant === 'compact' &&
            'group-data-[tight]/region:flex group-data-[tight]/region:w-full group-data-[tight]/region:shrink-0 group-data-[tight]/region:items-center group-data-[tight]/region:gap-1.5',
        )}>
        {attachments === undefined ? null : (
          <div
            data-slot="question-context-pages"
            className={cn(
              'w-full min-w-0',
              attachmentsVariant === 'compact'
                ? 'shrink-0 group-data-[tight]/region:w-auto group-data-[tight]/region:flex-1'
                : 'min-h-[80px] overflow-y-auto',
            )}>
            <QuestionAttachments
              threadRunId={threadRunId}
              set={attachments}
              variant={attachmentsVariant}
            />
          </div>
        )}
        {more ? (
          <div className="order-2 shrink-0 group-data-[pages-only]/region:hidden group-data-[tight]/region:order-none group-data-[tight]/region:ml-auto">
            <ThreadActionButton
              slot="thread-question-show-context"
              label={
                open
                  ? 'Hide the messages before the question'
                  : 'Show the messages before the question'
              }
              title={
                open
                  ? 'Show only the last message'
                  : 'Show the last few messages of the chat before it asked'
              }
              icon={<FoldChevron open={open} />}
              reachDown
              onClick={toggle}>
              {open ? 'Hide messages' : 'Show messages'}
            </ThreadActionButton>
          </div>
        ) : null}
      </div>
      {hidden ? null : (
        <ThreadRunBindings reader={readContext} threadRunId={threadRunId}>
          <ContextMessages
            state={context}
            expanded={open}
            className="order-1 group-data-[pages-only]/region:hidden"
          />
        </ThreadRunBindings>
      )}
    </div>
  );
}
