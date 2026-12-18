import { MessageSquare } from 'lucide-react';

import { cn } from '../components/ui/utils';

export interface CommentCounts {
  drafts: number;
  sent: number;
}

export function countComments(
  comments: readonly { status: string }[],
): CommentCounts {
  return {
    drafts: comments.filter((comment) => comment.status === 'draft').length,
    sent: comments.filter((comment) => comment.status === 'sent').length,
  };
}

export function commentsPhrase({ drafts, sent }: CommentCounts): string {
  const total = drafts + sent;
  const words = `${total} ${total === 1 ? 'comment' : 'comments'}`;
  return drafts === 0
    ? words
    : drafts === total
      ? `${words}, not sent`
      : `${words}, ${drafts} not sent`;
}

/** The open review comments of a file, a folder, a pull request or the whole changes chip: the speech glyph and their count, in the attention hue while any is not sent and the success hue once all are; the words are its label only. */
export function ReviewCommentsMark({
  counts,
  slot = 'review-comments-mark',
  size = 'small',
}: {
  counts: CommentCounts;
  slot?: string;
  size?: 'small' | 'header';
}): React.JSX.Element | null {
  const total = counts.drafts + counts.sent;
  if (total === 0) {
    return null;
  }
  const phrase = commentsPhrase(counts);
  return (
    <span
      data-slot={slot}
      role="img"
      aria-label={phrase}
      title={phrase}
      className={cn(
        'flex shrink-0 items-center tabular-nums',
        size === 'small' ? 'gap-[2px] text-[11px]' : 'gap-[4px] text-[12px]',
        counts.drafts > 0 ? 'text-attention' : 'text-success',
      )}>
      <MessageSquare
        className={size === 'small' ? 'size-[12px]' : 'size-[14px]'}
        aria-hidden
      />
      {total}
    </span>
  );
}
