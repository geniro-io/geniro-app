import { cn } from './ui/utils';

/**
 * One activatable sidebar list row: active highlight and full keyboard
 * activation. Content is either the default title/subtitle stack or, for
 * richer rows, custom `children`.
 *
 * Three consumers: the chat list (`chats/chat-list-item.tsx`), the team
 * library (`teams/team-card.tsx`) and the projects table
 * (`projects/project-row.tsx`). The last two pass
 * `active={false}` throughout — nothing there is "current". The library also
 * neutralizes the sidebar dress (`bg-transparent`, no padding) so the `Card` nested inside
 * paints the surface, since what it needs is the a11y structure below. That structure is not optional
 * decoration: the library previously hand-rolled it as a `role="button"` div
 * with an Enter/Space keydown handler and a nested delete button, which ARIA
 * forbids and which needed an event dam to keep a delete click out of the
 * open handler.
 *
 * Structure: the li keeps its listitem semantics ("x of N" enumeration) and
 * the activation surface is a REAL button layered under the content — ARIA
 * forbids interactive descendants inside a button role, and the chat row
 * nests a rename control. The content stack is pointer-events-none so row
 * clicks reach the overlay button; nested interactive elements re-enable
 * their own pointer events (`[&_button]`, `[&_a]`, `[&_input]` — an inline
 * rename field is the third, and a bare `<input>` would otherwise inherit
 * `pointer-events-none` and be unclickable).
 */
export function NavListItem({
  active,
  beside = false,
  title,
  subtitle,
  className,
  contentClassName,
  activateClassName,
  children,
  onActivate,
  activateLabel,
  activateRef,
  suspendActivation = false,
  draggable = false,
  onDragStart,
  onDragOver,
  onDragEnd,
  onContextMenu,
  onPointerDown,
  data,
}: {
  active: boolean;
  /** Open as well, in the half the keys do not go to. */
  beside?: boolean;
  title?: string;
  subtitle?: string;
  className?: string;
  /** Classes for the content box over the activation button, e.g. to fill a tall row. */
  contentClassName?: string;
  /** Classes for the activation button, e.g. a card's own focus. */
  activateClassName?: string;
  children?: React.ReactNode;
  onActivate: (event: React.MouseEvent) => void;
  /** Accessible name of the activation button (defaults to `title`). */
  activateLabel?: string;
  activateRef?: React.Ref<HTMLButtonElement>;
  /**
   * Drop the whole-row activation surface while a nested control owns the
   * row (the chat row's inline rename). Re-enabling pointer events on the
   * input is not enough on its own: the overlay spans the entire row, so it
   * still swallows every click BESIDE the field — including the one that ends
   * an edit — and stays in the tab order competing for focus with it.
   */
  suspendActivation?: boolean;
  /**
   * Dragging the ROW itself — the chat list moves a conversation into a group
   * by dragging it there.
   *
   * On the `li` rather than on the content stack: the activation overlay spans
   * the row and would otherwise be what the pointer grabs, so a drag begun
   * anywhere but the text would do nothing.
   *
   * `onDragOver` is here for the one question a drop zone cannot answer:
   * WHICH row the pointer is over. Where a gesture lands is still the zone's
   * business — `dragover` bubbles up to it either way, and the row's own
   * handler runs first without stopping it — but a list that rearranges
   * itself under the cursor has to be told the row, not the section.
   */
  draggable?: boolean;
  onDragStart?: (event: React.DragEvent) => void;
  onDragOver?: (event: React.DragEvent) => void;
  onDragEnd?: (event: React.DragEvent) => void;
  /**
   * Right-click anywhere on the row.
   *
   * On the `li` for the same reason the drag handlers are: the activation
   * overlay spans the whole row, so a handler on the content would miss every
   * click that did not land on the text — which on a four-line row is most of
   * it.
   */
  onContextMenu?: (event: React.MouseEvent) => void;
  onPointerDown?: (event: React.PointerEvent<HTMLElement>) => void;
  /** `data-*` attributes for the row's `li`, which specs and stands find it by. */
  data?: Readonly<Record<`data-${string}`, string>>;
}): React.JSX.Element {
  return (
    <li
      {...data}
      draggable={draggable}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDragEnd={onDragEnd}
      onContextMenu={onContextMenu}
      onPointerDown={onPointerDown}
      className={cn(
        'relative flex cursor-pointer flex-col gap-0.5 rounded-md px-2.5 py-2 hover:bg-accent/50',
        (active || beside) &&
          'bg-accent shadow-[inset_0_0_0_1px_var(--border)] before:absolute before:top-[8px] before:bottom-[8px] before:left-0 before:w-[3px]',
        active && 'before:bg-primary',
        beside && 'before:bg-muted-foreground/50',
        className,
      )}>
      {suspendActivation ? null : (
        <button
          ref={activateRef}
          type="button"
          aria-label={activateLabel ?? title}
          aria-current={active ? true : undefined}
          onClick={onActivate}
          className={cn(
            'absolute inset-0 cursor-pointer rounded-[inherit] outline-none focus-visible:ring-2 focus-visible:ring-ring/50 max-sm:focus-visible:ring-inset',
            activateClassName,
          )}
        />
      )}
      <div
        className={cn(
          'pointer-events-none relative flex min-w-0 flex-col gap-0.5 [&_a]:pointer-events-auto [&_button]:pointer-events-auto [&_input]:pointer-events-auto',
          contentClassName,
        )}>
        {children ?? (
          <>
            <span className="truncate text-sm font-medium">{title}</span>
            {subtitle ? (
              <span className="text-xs text-muted-foreground">{subtitle}</span>
            ) : null}
          </>
        )}
      </div>
    </li>
  );
}
