import * as React from 'react';

import { FoldChevron } from './ui/fold-chevron';
import { Row } from './ui/row';
import { cn } from './ui/utils';
import { useNear } from './when-near';

export interface TreeListRow {
  id: string;
  depth: number;
  parentId: string | null;
  /** Null for a leaf; whether a branch is unfolded otherwise. */
  open: boolean | null;
  content: React.ReactNode;
  title?: string;
  selected?: boolean;
  dimmed?: boolean;
  /** A row whose content is a heading: its press only folds, and it stands out. */
  heading?: boolean;
  /** What a leaf shows in the chevron's place, such as its kind. */
  lead?: React.ReactNode;
}

const INDENT_PX = 12;
const BASE_PX = 4;

/**
 * Rows of a tree drawn flat, each at its depth, as a file tree reads: a branch
 * folds and unfolds on a press, Enter or Space; the arrow keys walk the rows
 * shown, Left folds a branch or goes to its parent, Right unfolds one or goes
 * into it; a leaf's press, Enter or Space activates it.
 */
export function TreeList({
  rows,
  label,
  onToggle,
  onActivate,
  className,
}: {
  rows: readonly TreeListRow[];
  label: string;
  onToggle: (id: string, open: boolean) => void;
  onActivate: (id: string) => void;
  className?: string;
}): React.JSX.Element {
  const [focusId, setFocusId] = React.useState<string | null>(null);
  const elements = React.useRef(new Map<string, HTMLElement>());
  const current =
    rows.find((row) => row.id === focusId) ??
    rows.find((row) => row.selected === true) ??
    rows[0] ??
    null;

  const selectedId = rows.find((row) => row.selected === true)?.id ?? null;
  React.useEffect(() => {
    if (selectedId !== null) {
      elements.current.get(selectedId)?.scrollIntoView?.({ block: 'nearest' });
    }
  }, [selectedId]);

  const focusRow = (id: string): void => {
    setFocusId(id);
    elements.current.get(id)?.focus();
  };

  const press = (row: TreeListRow): void => {
    setFocusId(row.id);
    if (row.open === null) {
      onActivate(row.id);
    } else {
      onToggle(row.id, !row.open);
    }
  };

  const onKeyDown = (
    event: React.KeyboardEvent<HTMLElement>,
    row: TreeListRow,
    index: number,
  ): void => {
    const move = (to: TreeListRow | undefined): void => {
      event.preventDefault();
      if (to !== undefined) {
        focusRow(to.id);
      }
    };
    switch (event.key) {
      case 'ArrowDown':
        move(rows[index + 1]);
        return;
      case 'ArrowUp':
        move(rows[index - 1]);
        return;
      case 'Home':
        move(rows[0]);
        return;
      case 'End':
        move(rows[rows.length - 1]);
        return;
      case 'ArrowRight':
        event.preventDefault();
        if (row.open === false) {
          onToggle(row.id, true);
        } else if (row.open === true && rows[index + 1]?.parentId === row.id) {
          focusRow(rows[index + 1]!.id);
        }
        return;
      case 'ArrowLeft':
        event.preventDefault();
        if (row.open === true) {
          onToggle(row.id, false);
        } else if (row.parentId !== null) {
          focusRow(row.parentId);
        }
        return;
      case 'Enter':
      case ' ':
        event.preventDefault();
        press(row);
        return;
      default:
    }
  };

  return (
    <ul
      role="tree"
      aria-label={label}
      data-slot="tree-list"
      className={cn('m-0 flex list-none flex-col p-0', className)}>
      {rows.map((row, index) => (
        <li
          key={row.id}
          ref={(element) => {
            if (element === null) {
              elements.current.delete(row.id);
            } else {
              elements.current.set(row.id, element);
            }
          }}
          role="treeitem"
          data-tree-id={row.id}
          aria-level={row.depth + 1}
          aria-expanded={row.open === null ? undefined : row.open}
          aria-selected={row.selected === true}
          aria-current={row.selected === true ? 'true' : undefined}
          tabIndex={current?.id === row.id ? 0 : -1}
          title={row.title}
          onClick={() => press(row)}
          onFocus={(event) => {
            if (event.target === event.currentTarget) {
              setFocusId(row.id);
            }
          }}
          onKeyDown={(event) => onKeyDown(event, row, index)}
          style={{ paddingLeft: `${BASE_PX + row.depth * INDENT_PX}px` }}
          className={cn(
            'flex min-h-[28px] cursor-pointer items-center rounded-md pr-[6px] text-[12.5px] select-none focus-outline-inset is-hover:bg-accent max-sm:min-h-touch',
            row.selected === true && 'bg-accent',
            row.dimmed === true && 'text-muted-foreground',
            row.heading === true &&
              'mt-[4px] min-h-[32px] font-medium first:mt-0',
          )}>
          <TreeRowBody row={row} />
        </li>
      ))}
    </ul>
  );
}

/** The inside of a row, drawn as it comes near the view: its height is the row's own either way. */
function TreeRowBody({ row }: { row: TreeListRow }): React.JSX.Element {
  const { ref, near } = useNear();
  if (!near) {
    return <span ref={ref} className="h-[18px] w-full" />;
  }
  return (
    <Row gap={1.5} className="w-full">
      {row.open === null ? (
        <span
          aria-hidden={row.lead === undefined ? true : undefined}
          className="flex size-[14px] shrink-0 items-center justify-center">
          {row.lead}
        </span>
      ) : (
        <FoldChevron open={row.open} className="size-[14px] text-hint" />
      )}
      {row.content}
    </Row>
  );
}
