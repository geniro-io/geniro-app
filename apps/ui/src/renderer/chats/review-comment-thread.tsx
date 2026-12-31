import { useContext, useEffect, useRef, useState } from 'react';

import { LiveExpandableTextarea } from '../components/expandable-textarea';
import { useLiveValueFact, useOwnLiveValue } from '../components/live-value';
import { holdsWords } from '../components/overlay-closers';
import { Button } from '../components/ui/button';
import { dialogCardOf, useFocusBack } from '../components/ui/return-focus';
import { Tag } from '../components/ui/tag';
import { cn } from '../components/ui/utils';
import { markHiddenChars } from './hidden-char-marks';
import { ReviewThreadContext, useReviewEntries } from './review-memory';
import type { ReviewComment } from './use-review-comments';

export function reviewLineLabel(
  side: ReviewComment['side'],
  startLine: number | null,
  endLine: number | null,
): string {
  if (side === 'file' || startLine === null) {
    return 'Whole file';
  }
  const end = endLine ?? startLine;
  const lines =
    end === startLine ? `Line ${startLine}` : `Lines ${startLine}–${end}`;
  return side === 'old' ? `${lines} (removed)` : lines;
}

/** The code a comment quoted, wrapped to its container's width, hidden characters shown as marks. */
export function ReviewQuote({ quote }: { quote: string }): React.JSX.Element {
  return (
    <pre className="m-0 rounded-md bg-muted/50 px-2 py-1 font-mono text-xs break-words whitespace-pre-wrap text-muted-foreground">
      {markHiddenChars(quote)}
    </pre>
  );
}

/** The keys of a review text field: Cmd/Ctrl+Enter submits it, Esc closes it without closing the screen. */
export function reviewFieldKeys(
  onSubmit: () => void,
  onCancel: () => void,
): (event: React.KeyboardEvent) => void {
  return (event) => {
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      onSubmit();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onCancel();
    }
  };
}

/**
 * The field a comment is written in, in the diff under its lines: Cmd/Ctrl+Enter
 * adds it, Esc closes it. Under a `draftKey` the words stay until they are added
 * or Cancel is pressed.
 */
export function ReviewCommentEditor({
  heading,
  outdatedQuote,
  initial = '',
  draftKey,
  autoFocus = true,
  onSubmit,
  onCancel,
  returnFocus,
}: {
  heading: string;
  /** What the field was opened on, when the diff no longer says where that is. */
  outdatedQuote?: string;
  initial?: string;
  draftKey?: string;
  autoFocus?: boolean;
  onSubmit: (body: string) => Promise<void>;
  onCancel: () => void;
  /** Where the keyboard goes once the field closes; the dialog's card when nothing is there. */
  returnFocus?: () => HTMLElement | null | undefined;
}): React.JSX.Element {
  const texts = useReviewEntries('texts');
  const inThread = useContext(ReviewThreadContext) !== null;
  const stoodIn = useRef<Element | null>(null);
  const closing = useFocusBack(
    true,
    () => returnFocus?.() ?? dialogCardOf(stoodIn.current),
  );
  const close = (): void => {
    closing();
    onCancel();
  };
  const [kept] = useState(() =>
    draftKey === undefined ? null : texts.read(draftKey),
  );
  const body = useOwnLiveValue(kept ?? initial);
  const drop = (): void => {
    if (draftKey !== undefined) {
      texts.write(draftKey, null);
    }
  };
  useEffect(
    () =>
      draftKey === undefined
        ? undefined
        : body.subscribe(() => {
            const value = body.get();
            texts.write(
              draftKey,
              value === initial || value.trim() === '' ? null : value,
            );
          }),
    // `texts` is made anew each render and writes the same thread.
    [body, draftKey, initial],
  );
  const bodyEmpty = useLiveValueFact(body, (value) => value.trim() === '');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const submit = async (): Promise<void> => {
    const text = body.get().trim();
    if (text === '' || busy) {
      return;
    }
    setBusy(true);
    setFailed(null);
    try {
      await onSubmit(text);
      drop();
      close();
    } catch (err) {
      setFailed(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div
      ref={(node) => {
        stoodIn.current = node?.closest('[role="dialog"]') ?? stoodIn.current;
      }}
      data-slot="review-comment-editor"
      {...holdsWords(!bodyEmpty, {
        kept: inThread && draftKey !== undefined,
      })}
      className="flex flex-col gap-2 rounded-lg border border-border bg-card p-3 font-sans"
      onKeyDown={reviewFieldKeys(
        () => void submit(),
        busy ? () => undefined : close,
      )}>
      <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
        <span>{heading}</span>
        {outdatedQuote === undefined ? null : <Tag>Outdated</Tag>}
      </div>
      {outdatedQuote ? <ReviewQuote quote={outdatedQuote} /> : null}
      <LiveExpandableTextarea
        ariaLabel="Review comment"
        title={heading}
        text={body}
        rows={3}
        autoFocus={autoFocus}
        expandable={false}
        placeholder="Leave a comment for the agent"
      />
      {failed === null ? null : (
        <p className="text-xs text-destructive">{failed}</p>
      )}
      <div data-keyboard-actions="" className="flex justify-end gap-2">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={busy}
          onClick={() => {
            drop();
            close();
          }}>
          Cancel
        </Button>
        <Button
          type="button"
          size="sm"
          busy={busy}
          disabled={!busy && bodyEmpty}
          onClick={() => void submit()}>
          Add to review
        </Button>
      </div>
    </div>
  );
}

const AGENT_BADGE: Record<NonNullable<ReviewComment['agentStatus']>, string> = {
  fixed: 'Agent: fixed',
  not_fixed: 'Agent: not fixed',
};

/** One comment beside its code: its state, the agent's answer and what the user can do next. */
export function ReviewCommentThread({
  comment,
  outdated,
  outsideDiff = false,
  filesUnread = false,
  apart = false,
  readOnly = false,
  onEdit,
  onDelete,
  onStatus,
}: {
  comment: ReviewComment;
  outdated: boolean;
  /** Its lines are in no hunk. */
  outsideDiff?: boolean;
  /** Its file could not be read just now, so nothing tells whether it still fits. */
  filesUnread?: boolean;
  apart?: boolean;
  readOnly?: boolean;
  onEdit: (body: string) => Promise<void>;
  onDelete: () => Promise<void>;
  onStatus: (status: 'resolved' | 'sent') => Promise<void>;
}): React.JSX.Element {
  const editingEntries = useReviewEntries('editing');
  const [editing, setEditingState] = useState(
    () =>
      comment.status === 'draft' && editingEntries.read(comment.id) === true,
  );
  const [pressed, setPressed] = useState(false);
  const editRef = useRef<HTMLButtonElement>(null);
  const setEditing = (next: boolean): void => {
    setEditingState(next);
    editingEntries.write(comment.id, next ? true : null);
  };
  const [unfolded, setUnfolded] = useState(false);
  const resolved = comment.status === 'resolved';
  if (resolved && !unfolded) {
    return (
      <div
        data-slot="review-comment-thread"
        data-comment-number={comment.number}
        className="flex items-center gap-2 rounded-lg border border-border/60 bg-muted/40 px-3 py-1.5 font-sans text-xs text-muted-foreground">
        <span className="tabular-nums">#{comment.number}</span>
        <span>Resolved</span>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="ml-auto px-2 text-xs"
          onClick={() => setUnfolded(true)}>
          Open
        </Button>
      </div>
    );
  }
  if (editing && !readOnly) {
    return (
      <ReviewCommentEditor
        heading={reviewLineLabel(
          comment.side,
          comment.startLine,
          comment.endLine,
        )}
        initial={comment.body}
        draftKey={`edit:${comment.id}`}
        autoFocus={pressed}
        onSubmit={onEdit}
        onCancel={() => setEditing(false)}
        returnFocus={() => editRef.current}
      />
    );
  }
  const draft = comment.status === 'draft';
  return (
    <div
      data-slot="review-comment-thread"
      data-comment-number={comment.number}
      className={cn(
        'flex min-w-0 flex-col gap-2 rounded-lg border bg-card p-3 font-sans text-sm',
        draft ? 'border-primary/40' : 'border-border',
      )}>
      <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
        <span className="tabular-nums text-foreground">#{comment.number}</span>
        <span>You</span>
        <Tag>{draft ? 'Draft' : resolved ? 'Resolved' : 'Sent'}</Tag>
        {filesUnread ? (
          <Tag>Its files were not read</Tag>
        ) : outdated ? (
          <Tag>Outdated</Tag>
        ) : outsideDiff ? (
          <Tag>Outside the diff</Tag>
        ) : null}
        {comment.agentStatus === null ? null : (
          <Tag
            className={cn(
              comment.agentStatus === 'fixed' ? 'text-success' : 'text-warning',
            )}>
            {AGENT_BADGE[comment.agentStatus]}
          </Tag>
        )}
        {apart || comment.side === 'file' ? (
          <span>
            {reviewLineLabel(comment.side, comment.startLine, comment.endLine)}
          </span>
        ) : null}
      </div>
      {apart && comment.quote !== '' ? (
        <ReviewQuote quote={comment.quote} />
      ) : null}
      <p className="break-words whitespace-pre-wrap text-foreground">
        {comment.body}
      </p>
      {comment.agentReply === null ? null : (
        <div className="min-w-0 rounded-md border-l-2 border-primary/50 bg-muted/40 px-2 py-1.5">
          <p className="text-xs font-medium text-muted-foreground">Agent</p>
          <p className="break-words whitespace-pre-wrap text-foreground">
            {comment.agentReply}
          </p>
        </div>
      )}
      {readOnly ? null : (
        <div className="flex flex-wrap justify-end gap-1">
          {draft ? (
            <Button
              ref={editRef}
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                setPressed(true);
                setEditing(true);
              }}>
              Edit
            </Button>
          ) : null}
          {comment.status === 'sent' ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => void onStatus('resolved')}>
              Resolve
            </Button>
          ) : null}
          {resolved ||
          (comment.status === 'sent' && comment.agentStatus !== null) ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              title="Reopen it: the agent's answer stays, its mark goes"
              onClick={() => void onStatus('sent')}>
              Not fixed
            </Button>
          ) : null}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="text-destructive"
            onClick={() => void onDelete()}>
            Delete
          </Button>
        </div>
      )}
    </div>
  );
}
