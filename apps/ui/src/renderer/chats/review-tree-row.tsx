import { Check } from 'lucide-react';
import type { ReactNode } from 'react';

import { cn } from '../components/ui/utils';
import { type CommentCounts, ReviewCommentsMark } from './review-comments-mark';

export interface TreeMarks extends CommentCounts {
  viewed: boolean;
}

/** A row's Viewed tick and comment count, before its name; nothing at all on a row with neither, so its name starts at once. */
export function TreeMarkSlot({
  marks,
}: {
  marks: TreeMarks;
}): React.JSX.Element | null {
  if (!marks.viewed && marks.drafts + marks.sent === 0) {
    return null;
  }
  return (
    <span
      data-slot="tree-marks"
      className="flex shrink-0 items-center gap-[4px]">
      {marks.viewed ? (
        <span
          data-slot="tree-viewed"
          role="img"
          aria-label="Viewed"
          title="Viewed"
          className="flex text-success">
          <Check className="size-[14px]" aria-hidden />
        </span>
      ) : null}
      <ReviewCommentsMark counts={marks} slot="tree-comments" />
    </span>
  );
}

const KEPT_END = 12;

/** Where a name gives way: its extension, from its first dot, is kept whole (a name with none keeps its last six characters), and its start is cut. */
export function splitName(name: string): [string, string] {
  if (name.length <= KEPT_END) {
    return [name, ''];
  }
  const first = name.indexOf('.', 1);
  const last = name.lastIndexOf('.');
  const at =
    first > 0 && name.length - first <= KEPT_END
      ? first
      : last > 0 && name.length - last <= KEPT_END
        ? last
        : name.length - 6;
  return [name.slice(0, at), name.slice(at)];
}

/** A row's name, cut in its middle when the row is short of room, then what follows it, which leaves the line whole before the name gives way. */
export function TreeLine({
  name,
  trailing = null,
}: {
  name: string;
  trailing?: ReactNode;
}): React.JSX.Element {
  const [head, tail] = splitName(name);
  return (
    <span
      data-slot="tree-line"
      className="flex h-[18px] min-w-0 flex-1 flex-wrap content-start items-center gap-x-[6px] overflow-hidden leading-[18px]">
      <span
        data-slot="tree-name"
        className="flex max-w-full min-w-0 overflow-hidden whitespace-nowrap">
        <span
          className={cn(
            'shrink-[10000] truncate',
            head.length >= 4 && tail !== '' ? 'min-w-[2ch]' : 'min-w-0',
          )}>
          {head}
        </span>
        {tail === '' ? null : <span className="min-w-0 truncate">{tail}</span>}
      </span>
      {trailing === null ? null : (
        <span
          data-slot="tree-figures"
          className="ml-auto flex shrink-0 items-center gap-[6px] text-[11px] text-hint tabular-nums">
          {trailing}
        </span>
      )}
    </span>
  );
}
