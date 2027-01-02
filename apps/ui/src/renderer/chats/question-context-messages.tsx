import { MessagesSquare } from 'lucide-react';
import { useContext, useEffect, useRef, useState } from 'react';

import { LoadFailed } from '../components/load-state';
import { ThreadActionButton, ThreadHeadIcon } from '../components/thread-head';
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
  type ThreadContextReader,
  ThreadContextReaderContext,
} from './thread-question-context';
import { ThreadRunBindings } from './thread-run-bindings';
import { useThreadFlag } from './thread-ui-memory';

function messageLabel({ role, earlier }: ThreadContextMessage): string {
  return role === 'user'
    ? 'Sent to the chat'
    : earlier === true
      ? 'The agent, in an earlier turn'
      : 'The agent';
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
          {messageLabel(message)}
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
        {messageLabel(message)}
      </span>
      <MarkdownContent content={message.text} className="text-xs" />
    </div>
  );
}

/** Whether the folded messages have nothing of the asking turn to show: an earlier turn's words would read as the reason for this request. */
function onlyEarlier(state: ContextState): boolean {
  return state.kind === 'shown' && state.messages.at(-1)?.earlier === true;
}

/** The messages before the question: the last one as a preview, or all of them. */
function ContextMessages({
  state,
  expanded,
  onRetry,
  className,
}: {
  state: Exclude<ContextState, { kind: 'hidden' }>;
  expanded: boolean;
  onRetry: () => void;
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
        <LoadFailed
          layout="inline"
          what="the chat’s messages"
          onRetry={onRetry}
        />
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

/** The messages of a question's thread, as one reading its card and its toggle share. */
export interface QuestionContext {
  reader: ThreadContextReader;
  threadRunId: string;
  state: ContextState;
  /** Every message is shown in full. */
  open: boolean;
  toggle: () => void;
  /** Reads them again after a read that failed. */
  retry: () => void;
  toggleRef: React.RefObject<HTMLButtonElement | null>;
}

/**
 * Reads the messages a thread sent before a question. Folded, nothing is read
 * until the toggle is pressed; opened after a read that failed, they are read
 * again. Null where no reader is provided.
 */
export function useQuestionContext({
  threadRunId,
  threadRequestId,
  folded = false,
}: {
  threadRunId: string;
  /** The question's request id; null reads the thread's newest messages. */
  threadRequestId: string | null;
  folded?: boolean;
}): QuestionContext | null {
  const reader = useContext(ThreadContextReaderContext);
  const [state, setState] = useState<ContextState>(
    folded ? { kind: 'hidden' } : { kind: 'loading' },
  );
  const [expanded, setExpanded] = useThreadFlag(
    `question-context:${threadRunId}:${threadRequestId ?? 'latest'}:open`,
    false,
  );
  const toggleRef = useRef<HTMLButtonElement | null>(null);
  const hiddenRef = useRef(folded);
  const reading = useRef(0);
  const load = useLatestCallback((): void => {
    if (reader === null) {
      return;
    }
    hiddenRef.current = false;
    const read = (reading.current += 1);
    setState({ kind: 'loading' });
    reader.read(threadRunId, threadRequestId).then(
      (messages) => {
        if (reading.current === read) {
          setState({ kind: 'shown', messages });
        }
      },
      () => {
        if (reading.current === read) {
          setState({ kind: 'failed' });
        }
      },
    );
  }, [reader, threadRunId, threadRequestId]);
  useEffect(() => {
    if (!hiddenRef.current) {
      load();
    }
    return () => {
      reading.current += 1;
    };
  }, [load]);
  if (reader === null) {
    return null;
  }
  const open = state.kind !== 'hidden' && expanded;
  return {
    reader,
    threadRunId,
    state,
    open,
    toggle: () => {
      setExpanded(!open);
      if (!open && (state.kind === 'hidden' || state.kind === 'failed')) {
        load();
      }
    },
    retry: load,
    toggleRef,
  };
}

const TOGGLE_SLOT = 'thread-question-show-context';

function toggleLabel(open: boolean): string {
  return open
    ? 'Hide the messages before the question'
    : 'Show the messages before the question';
}

/** The toggle of those messages as an icon, for the head of a card that keeps them folded. */
export function QuestionContextToggle({
  context,
}: {
  context: QuestionContext;
}): React.JSX.Element {
  return (
    <ThreadHeadIcon
      ref={context.toggleRef}
      slot={TOGGLE_SLOT}
      label={toggleLabel(context.open)}
      title={context.open ? 'Hide messages' : 'Show messages'}
      icon={<MessagesSquare aria-hidden="true" />}
      expanded={context.open}
      onClick={context.toggle}
    />
  );
}

function ContextPages({
  threadRunId,
  attachments,
  variant,
}: {
  threadRunId: string;
  attachments: QuestionAttachmentSet;
  variant: AttachmentsVariant;
}): React.JSX.Element {
  return (
    <div
      data-slot="question-context-pages"
      className={cn(
        'w-full min-w-0',
        variant === 'compact'
          ? 'shrink-0 group-data-[tight]/region:w-auto group-data-[tight]/region:flex-1'
          : 'min-h-[80px] overflow-y-auto',
      )}>
      <QuestionAttachments
        threadRunId={threadRunId}
        set={attachments}
        variant={variant}
      />
    </div>
  );
}

const REGION_CLASS =
  'group/region -m-[3px] flex min-h-0 min-w-0 flex-col items-start gap-1.5 overflow-y-auto p-[3px] data-[away]:hidden max-sm:-mb-[16px] max-sm:pb-[16px]';

/**
 * What a card whose head holds the {@link QuestionContextToggle} draws above
 * its question: the pages it was asked about, and the messages while they are
 * open. Null with neither.
 */
export function QuestionContextFold({
  context,
  attachments,
}: {
  context: QuestionContext;
  attachments?: QuestionAttachmentSet;
}): React.JSX.Element | null {
  const { state, open } = context;
  const [region, setRegion] = useState<HTMLDivElement | null>(null);
  useContextRoom(region, state, open, attachments);
  if (attachments === undefined && !open) {
    return null;
  }
  return (
    <div
      ref={setRegion}
      data-slot={CONTEXT_REGION_SLOT}
      data-asked={open ? '' : undefined}
      className={REGION_CLASS}>
      {attachments === undefined ? null : (
        <ContextPages
          threadRunId={context.threadRunId}
          attachments={attachments}
          variant="compact"
        />
      )}
      {!open || state.kind === 'hidden' ? null : (
        <ThreadRunBindings
          reader={context.reader}
          threadRunId={context.threadRunId}>
          <ContextMessages
            state={state}
            expanded
            onRetry={() => {
              context.toggleRef.current?.focus({ preventScroll: true });
              context.retry();
            }}
          />
        </ThreadRunBindings>
      )}
    </div>
  );
}

/**
 * The messages a question's thread sent right before it. Folded, the last one
 * shows as a short preview, unless it is from an earlier turn; open, every one
 * shows in full.
 * Drawn in the Needs you gallery; the manager chat's card folds them whole
 * (`QuestionContextFold`). Nothing is drawn where no reader is provided.
 *
 * The pages the question was asked about are drawn above them, never folded with
 * the messages: exactly the `attachments` of its row, and none for a question
 * written before attachments existed. The pages are bound to the thread's run:
 * what the user picks on a page is kept for the thread, and no page is shared
 * from here.
 */
export function QuestionContextMessages({
  threadRunId,
  threadRequestId,
  attachments,
  attachmentsVariant = 'preview',
}: {
  threadRunId: string;
  /** The question's request id; null reads the thread's newest messages. */
  threadRequestId: string | null;
  /** Undefined for a question written before attachments existed. */
  attachments?: QuestionAttachmentSet;
  attachmentsVariant?: AttachmentsVariant;
}): React.JSX.Element | null {
  const context = useQuestionContext({ threadRunId, threadRequestId });
  const [region, setRegion] = useState<HTMLDivElement | null>(null);
  useContextRoom(region, context?.state, context?.open, attachments);
  if (context === null) {
    return null;
  }
  const { state, open } = context;
  const unquoted = onlyEarlier(state);
  const more =
    state.kind !== 'shown' ||
    state.messages.length > 1 ||
    open ||
    unquoted ||
    (state.messages[0]?.text.split('\n').length ?? 0) > 3 ||
    (state.messages[0]?.text.length ?? 0) > 240;
  return (
    <div
      ref={setRegion}
      data-slot={CONTEXT_REGION_SLOT}
      className={cn(REGION_CLASS, unquoted && '-ml-[11px] pl-[11px]')}>
      {/* In a card short of room its page cards and toggle share one row; a framed page shrinks and scrolls instead. */}
      <div
        className={cn(
          'contents',
          attachmentsVariant === 'compact' &&
            'group-data-[tight]/region:flex group-data-[tight]/region:w-full group-data-[tight]/region:shrink-0 group-data-[tight]/region:items-center group-data-[tight]/region:gap-1.5',
        )}>
        {attachments === undefined ? null : (
          <ContextPages
            threadRunId={threadRunId}
            attachments={attachments}
            variant={attachmentsVariant}
          />
        )}
        {more ? (
          <div
            className={cn(
              'order-2 shrink-0 group-data-[pages-only]/region:hidden group-data-[tight]/region:order-none group-data-[tight]/region:ml-auto',
              unquoted && '-ml-[8px]',
            )}>
            <ThreadActionButton
              slot={TOGGLE_SLOT}
              label={toggleLabel(open)}
              title={
                open
                  ? 'Show only the last message'
                  : 'Show the last few messages of the chat before it asked'
              }
              icon={<FoldChevron open={open} />}
              reachDown
              onClick={context.toggle}>
              {open ? 'Hide messages' : 'Show messages'}
            </ThreadActionButton>
          </div>
        ) : null}
      </div>
      {state.kind === 'hidden' || (!open && unquoted) ? null : (
        <ThreadRunBindings reader={context.reader} threadRunId={threadRunId}>
          <ContextMessages
            state={state}
            expanded={open}
            onRetry={context.retry}
            className="order-1 group-data-[pages-only]/region:hidden"
          />
        </ThreadRunBindings>
      )}
    </div>
  );
}

/**
 * The same messages at the foot of a card that says itself why it asks: whole
 * and out of the way, and read only once the reader opens them.
 */
export function QuestionContextDisclosure({
  threadRunId,
  threadRequestId,
}: {
  threadRunId: string;
  threadRequestId: string;
}): React.JSX.Element | null {
  const context = useQuestionContext({
    threadRunId,
    threadRequestId,
    folded: true,
  });
  if (context === null) {
    return null;
  }
  const { state, open } = context;
  return (
    <div className="flex min-w-0 flex-col items-start gap-1.5">
      <div className="-ml-[8px]">
        <ThreadActionButton
          slot={TOGGLE_SLOT}
          label={toggleLabel(open)}
          title="The last few messages of the chat before it asked"
          icon={<FoldChevron open={open} />}
          reachDown
          onClick={context.toggle}>
          {open ? 'Hide messages' : 'Show messages'}
        </ThreadActionButton>
      </div>
      {!open || state.kind === 'hidden' ? null : (
        <ThreadRunBindings reader={context.reader} threadRunId={threadRunId}>
          <ContextMessages state={state} expanded onRetry={context.retry} />
        </ThreadRunBindings>
      )}
    </div>
  );
}
