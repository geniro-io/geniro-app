import { Check } from 'lucide-react';
import { type ReactNode, useMemo } from 'react';

import { fitsWithin } from '../components/fits-within';
import { useElementSize } from '../components/use-element-size';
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

/** A name shortened to what `fits` allows: its start cut first, behind one ellipsis, its extension kept whole. */
const KEPT_START = 3;

function longestCut(
  head: string,
  tail: string,
  fits: (candidate: string) => boolean,
): number {
  let low = 0;
  let high = head.length - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (fits(`${head.slice(0, middle)}…${tail}`)) {
      low = middle;
    } else {
      high = middle - 1;
    }
  }
  return Math.max(0, low);
}

/** A name shortened to what `fits` allows: its start cut first, behind one ellipsis, its extension kept whole — from its first dot, or only its last extension when that leaves a few more letters of its start. */
export function fitName(
  name: string,
  fits: (candidate: string) => boolean,
): string {
  if (fits(name)) {
    return name;
  }
  const [head, tail] = splitName(name);
  const keep = longestCut(head, tail, fits);
  const last = name.lastIndexOf('.');
  if (keep < KEPT_START && last > 0 && name.length - last < tail.length) {
    const shortHead = name.slice(0, last);
    const shortTail = name.slice(last);
    const shortKeep = longestCut(shortHead, shortTail, fits);
    if (shortKeep >= KEPT_START) {
      return `${shortHead.slice(0, shortKeep).replace(/\.+$/, '')}…${shortTail}`;
    }
  }
  return `${head.slice(0, keep).replace(/\.+$/, '')}…${tail}`;
}

function TreeName({ name }: { name: string }): React.JSX.Element {
  const [measure, { width }, element] = useElementSize<HTMLSpanElement>();
  const shown = useMemo(() => {
    const fits = fitsWithin(element, width, name);
    return fits === null ? name : fitName(name, fits);
  }, [element, width, name]);
  return (
    // The hidden copy of the whole name sizes the box, so cutting never narrows it.
    <span
      ref={measure}
      data-slot="tree-name"
      data-full={name}
      className="block max-w-full min-w-0 overflow-hidden text-ellipsis whitespace-pre before:invisible before:block before:h-0 before:overflow-hidden before:content-[attr(data-full)]">
      {shown}
    </span>
  );
}

/** A row's name, cut in its start when the row is short of room with its extension kept, then what follows it, which leaves the line whole before the name gives way. */
export function TreeLine({
  name,
  trailing = null,
}: {
  name: string;
  trailing?: ReactNode;
}): React.JSX.Element {
  return (
    <span
      data-slot="tree-line"
      className="flex h-[18px] min-w-0 flex-1 flex-wrap content-start items-center gap-x-[6px] overflow-hidden leading-[18px]">
      <TreeName name={name} />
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
