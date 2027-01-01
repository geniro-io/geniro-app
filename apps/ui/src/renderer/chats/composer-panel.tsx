import { Check, ChevronRight } from 'lucide-react';
import * as React from 'react';

import { ErrorText } from '../components/error-text';
import { SearchField, useSearchQuery } from '../components/search-panel';
import { ShowAllButton, useShowAll } from '../components/show-all';
import { BottomSheet } from '../components/ui/bottom-sheet';
import {
  Menu,
  MENU_PANEL_SELECTOR,
  type MenuGroup,
} from '../components/ui/menu';
import { Popover } from '../components/ui/popover';
import { focusOnNothing } from '../components/ui/return-focus';
import { Row, rowHintInk, RowText } from '../components/ui/row';
import { SwitchMark } from '../components/ui/switch';
import { cn } from '../components/ui/utils';
import { useLatestCallback } from '../components/use-latest-callback';
import { useNarrowViewport } from '../components/use-narrow-viewport';
import {
  type Point,
  type PointerExit,
  pointOf,
  type RowHoverGrace,
  useRowHoverGrace,
} from '../components/use-pointer-grace';

/**
 * One row of a composer panel: a choice made here, or a level it opens.
 *
 * A row either commits (`onSelect`) or opens its `submenu`, never both. The
 * submenu is the shared `Menu` at its second level, so its values, search,
 * checkmarks and keyboard behaviour are the menu's own.
 */
export interface PanelItem {
  key: string;
  label: string;
  icon?: React.ReactNode;
  /** A face or stack of faces, drawn at its own size where an icon's box would cut it. */
  face?: React.ReactNode;
  /** A second line under the label, muted. */
  subLabel?: string;
  /** The right-hand value: a word, or a node such as a coloured dot and a name. */
  hint?: React.ReactNode;
  checked?: boolean;
  /** An on/off row, drawn with a switch; a press turns it and leaves the panel open. */
  switched?: boolean;
  tone?: 'destructive';
  disabled?: boolean;
  title?: string;
  /** On a phone the label wraps instead of being cut: `MenuItem.wrap`. */
  wrap?: boolean;
  /** A command rather than a value ("Choose folder…"): it closes the panel even where picks keep it open. */
  action?: boolean;
  /** `true` when the pointer or the keyboard focus enters the row, `false` when it leaves. */
  onActiveChange?: (active: boolean) => void;
  onSelect?: () => void;
  submenu?: PanelSubmenu;
  /** On a phone: a level of panel rows with its own search, which a pick leaves for the list above. */
  level?: PanelLevel;
}

export interface PanelLevel {
  title: string;
  search?: PanelPane['search'];
  sections: PanelSection[];
}

export interface PanelSubmenu {
  groups: MenuGroup[];
  /** The current value of this level, which gets the checkmark. */
  value?: string;
  /** A wider level: the directory list, whose rows carry the path and a checkmark. */
  wide?: boolean;
  /** Receives the value of a row picked anywhere in this level. */
  onSelect: (value: string) => void;
  searchPlaceholder?: string;
  /** A pick here leaves the panel and this level open: a level of settings changed several at a time. */
  stayOpen?: boolean;
}

export interface PanelSection {
  /** A small heading over the rows, in the menu's group style. */
  label?: string;
  /** A sentence about the section, muted, above its rows. */
  note?: string;
  /** Static content under the label and note, above the rows: text, never a button. */
  content?: React.ReactNode;
  /** A hairline above the section, separating it from the one before. */
  divider?: boolean;
  /** Only the first `limit` rows until Show all is pressed; the checked row is always one of them. */
  fold?: { limit: number; noun: string };
  items: PanelItem[];
}

export interface PanelPane {
  width: number;
  /** A filter field over the rows, when the pane has one. */
  search?: {
    label: string;
    placeholder: string;
    value: string;
    onValueChange: (value: string) => void;
  };
  sections: PanelSection[];
  /** Draws the pane's own rows inside something with state of its own, which redraws this pane alone; a phone's sheet shows the sections. */
  follow?: (own: React.ReactNode) => React.ReactNode;
}

/**
 * The rows of a shared menu's groups, as the panel draws them on a phone; a row
 * is checked by the menu's own rule, its `checked` else a match with `value`.
 */
export function menuGroupsToSections(
  groups: MenuGroup[],
  onPick: (value: string) => void,
  stayOpen = false,
  value?: string,
): PanelSection[] {
  return groups.map((group) => ({
    ...(group.label === undefined ? {} : { label: group.label }),
    items: group.items.map((item) => ({
      key: item.value,
      label: item.label,
      ...(item.icon === undefined ? {} : { icon: item.icon }),
      ...(item.subLabel === undefined ? {} : { subLabel: item.subLabel }),
      ...(item.hint === undefined ? {} : { hint: item.hint }),
      ...(item.checked === undefined
        ? value === undefined || item.submenu !== undefined
          ? {}
          : { checked: item.action !== true && item.value === value }
        : { checked: item.checked }),
      ...(item.disabled === undefined ? {} : { disabled: item.disabled }),
      ...(item.tone === undefined ? {} : { tone: item.tone }),
      ...(item.title === undefined ? {} : { title: item.title }),
      ...(item.wrap === undefined ? {} : { wrap: item.wrap }),
      ...(item.action === true || item.closesMenu === true
        ? { action: true }
        : {}),
      ...(item.submenu === undefined
        ? { onSelect: () => onPick(item.value) }
        : {
            submenu: {
              groups: item.submenu,
              onSelect: onPick,
              stayOpen,
            },
          }),
    })),
  }));
}

function closesPanel(groups: MenuGroup[], value: string): boolean {
  return groups.some((group) =>
    group.items.some(
      (item) =>
        (item.value === value &&
          (item.action === true || item.closesMenu === true)) ||
        (item.submenu !== undefined && closesPanel(item.submenu, value)),
    ),
  );
}

export const PANEL_HEADING_CLASS =
  'px-[9px] pt-[6px] pb-[4px] text-[12px]/[16px] text-hint max-sm:text-[13px]/[18px]';

const NOTE_CLASS =
  'px-[9px] pb-[6px] text-[12px]/[16px] text-hint max-sm:text-[13px]/[18px]';

/** Every row of the panel and every Show all under one, in the order they are drawn. */
const FOCUSABLE_ROWS = 'button[data-slot^="composer-panel-"]:not(:disabled)';

interface PreviewHover {
  enter: (point: Point, row: Element, item: PanelItem) => void;
  leave: (exit: PointerExit, row: Element, item: PanelItem) => void;
  focus: (item: PanelItem, focused: boolean) => void;
  reset: () => void;
}

/** The hover rule of rows whose details stand beside the list: a mouse on its way to them changes nothing. */
function usePreviewHover(
  body: React.RefObject<HTMLDivElement | null>,
): PreviewHover {
  const grace = useRowHoverGrace(true);
  const shownKey = React.useRef<string | null>(null);
  const show = (item: PanelItem): void => {
    shownKey.current = item.key;
    item.onActiveChange?.(true);
  };
  const hide = (item: PanelItem): void => {
    if (shownKey.current === item.key) {
      shownKey.current = null;
    }
    item.onActiveChange?.(false);
  };
  const details = (): Element | null => {
    const pane =
      body.current?.querySelector('[data-slot="composer-panel-follow"]') ??
      null;
    return pane === null || pane.getBoundingClientRect().width === 0
      ? null
      : pane;
  };
  return {
    enter: (point, row, item) =>
      grace.enterRow(point, row, item.key, shownKey.current, () => show(item)),
    leave: (exit, row, item) =>
      grace.leaveRow(exit, row, item.key, shownKey.current, details(), () =>
        hide(item),
      ),
    focus: (item, focused) => {
      if (focused) {
        grace.stop();
        show(item);
      } else {
        hide(item);
      }
    },
    reset: () => {
      grace.stop();
      shownKey.current = null;
    },
  };
}

const ROW_CLASS = cn(
  'min-h-menu-item w-full min-w-0 rounded-lg px-[9px] text-left text-[13px] text-foreground outline-none max-sm:min-h-touch max-sm:text-[15px]',
  'transition-colors duration-fast ease-standard focus-outline is-hover:bg-accent',
  'disabled:cursor-not-allowed disabled:text-hint [&>svg]:shrink-0',
);

function PanelRowView({
  item,
  open,
  openKey,
  hover,
  preview,
  onOpen,
  onCloseSubmenu,
  onPicked,
}: {
  item: PanelItem;
  /** Whether this row's second level is showing. */
  open: boolean;
  /** The row whose second level is showing, across the whole panel. */
  openKey: string | null;
  /** Null in a phone's sheet, where a level opens on a press alone. */
  hover: RowHoverGrace | null;
  preview: PreviewHover;
  onOpen: () => void;
  onCloseSubmenu: () => void;
  /** A value was picked somewhere in this row's levels, or the row committed. */
  onPicked: () => void;
}): React.JSX.Element {
  const ref = React.useRef<HTMLButtonElement | null>(null);
  const pointerKind = React.useRef<string | null>(null);
  const submenu = item.submenu;
  const opens = submenu !== undefined || item.level !== undefined;
  return (
    <div
      className="relative"
      onMouseLeave={(event) => {
        if (pointerKind.current === 'mouse') {
          hover?.leaveRow(
            event.nativeEvent,
            event.currentTarget,
            item.key,
            openKey,
            event.currentTarget.querySelector(MENU_PANEL_SELECTOR),
            onCloseSubmenu,
          );
          if (item.onActiveChange !== undefined) {
            preview.leave(event.nativeEvent, event.currentTarget, item);
          }
        }
      }}>
      <button
        ref={ref}
        type="button"
        role={item.switched === undefined ? 'menuitem' : 'menuitemcheckbox'}
        data-slot="composer-panel-row"
        data-key={item.key}
        title={item.title}
        disabled={item.disabled}
        aria-checked={item.switched ?? item.checked}
        aria-haspopup={opens ? 'menu' : undefined}
        aria-expanded={opens ? open : undefined}
        className={cn(
          ROW_CLASS,
          open && 'bg-accent',
          item.tone === 'destructive' && 'text-destructive',
          item.subLabel !== undefined && 'py-[5px]',
        )}
        onPointerEnter={(event) => {
          pointerKind.current = event.pointerType;
          if (event.pointerType !== 'mouse') {
            item.onActiveChange?.(true);
          }
        }}
        onPointerLeave={() => {
          if (pointerKind.current !== 'mouse') {
            item.onActiveChange?.(false);
          }
        }}
        onMouseEnter={(event) => {
          if (pointerKind.current === 'mouse') {
            if (item.onActiveChange !== undefined) {
              preview.enter(pointOf(event), event.currentTarget, item);
            }
            hover?.enterRow(
              pointOf(event),
              event.currentTarget,
              item.key,
              openKey,
              submenu === undefined ? onCloseSubmenu : onOpen,
            );
          }
        }}
        onFocus={() => {
          if (item.onActiveChange !== undefined) {
            preview.focus(item, true);
          }
        }}
        onBlur={() => {
          if (item.onActiveChange !== undefined) {
            preview.focus(item, false);
          }
        }}
        onKeyDown={(event) => {
          if (opens && event.key === 'ArrowRight') {
            event.preventDefault();
            onOpen();
          }
        }}
        onClick={() => {
          if (opens) {
            onOpen();
            return;
          }
          item.onSelect?.();
          if (item.switched === undefined) {
            onPicked();
          }
        }}>
        <Row gap={2} className="w-full">
          {item.face === undefined ? null : (
            <span className="flex shrink-0 items-center">{item.face}</span>
          )}
          {item.icon === undefined ? null : (
            <span
              className={cn(
                'flex size-[14px] shrink-0 items-center justify-center text-muted-foreground max-sm:size-[18px] [&>svg]:size-[14px] max-sm:[&>svg]:size-[18px]',
                item.tone === 'destructive' && 'text-destructive',
              )}>
              {item.icon}
            </span>
          )}
          <span
            className={cn(
              'flex min-w-0 flex-1 flex-col',
              // What a level is called stays whole; the value beside it gives way.
              opens && item.subLabel === undefined && 'min-w-fit',
            )}>
            <RowText wrapOnPhone={item.wrap}>{item.label}</RowText>
            {item.subLabel === undefined ? null : (
              <RowText className="text-[12px]/[16px] text-hint max-sm:text-[13px]/[18px]">
                {item.subLabel}
              </RowText>
            )}
          </span>
          {item.hint === undefined ? null : (
            <span
              data-slot="composer-panel-row-hint"
              className={cn(
                'max-w-[60%] min-w-0 truncate pl-[12px] text-[12px]/[16px] tabular-nums max-sm:text-[13px]/[18px]',
                rowHintInk(item.disabled),
              )}>
              {item.hint}
            </span>
          )}
          {item.switched === undefined ? null : (
            <SwitchMark checked={item.switched} />
          )}
          {item.checked === true ? (
            <Check
              className="size-[14px] shrink-0 text-hint"
              aria-hidden="true"
            />
          ) : null}
          {opens ? (
            <ChevronRight
              className="size-[14px] shrink-0 text-hint"
              aria-hidden="true"
            />
          ) : null}
        </Row>
      </button>
      {submenu !== undefined && open ? (
        <Menu
          open
          key={item.key}
          groups={submenu.groups}
          value={submenu.value}
          className={submenu.wide === true ? 'w-[270px]' : undefined}
          searchPlaceholder={submenu.searchPlaceholder}
          stayOpenOnPick={submenu.stayOpen === true}
          side="right"
          anchor="viewport"
          triggerRef={ref}
          onSelect={(value) => {
            submenu.onSelect(value);
            if (
              submenu.stayOpen !== true ||
              closesPanel(submenu.groups, value)
            ) {
              onPicked();
            }
          }}
          onClose={onCloseSubmenu}
          onCloseSubmenu={onCloseSubmenu}
        />
      ) : null}
    </div>
  );
}

function foldedRows(items: PanelItem[], limit: number): PanelItem[] {
  if (items.length <= limit) {
    return items;
  }
  const head = items.slice(0, limit);
  const chosen = items.find((item) => item.checked === true);
  return chosen === undefined || head.includes(chosen)
    ? head
    : [...head.slice(0, -1), chosen];
}

/** One section's heading, note, static content and rows, drawn the same on a phone and beside it. */
function PanelSectionView({
  section,
  renderRow,
}: {
  section: PanelSection;
  renderRow: (item: PanelItem) => React.JSX.Element;
}): React.JSX.Element {
  const limit = section.fold?.limit ?? section.items.length;
  const { expanded, setExpanded } = useShowAll(section.items, limit);
  const shown = expanded ? section.items : foldedRows(section.items, limit);
  const rows = React.useRef<HTMLDivElement | null>(null);
  const revealed = React.useRef<string | null>(null);
  React.useLayoutEffect(() => {
    const key = revealed.current;
    if (key === null) {
      return;
    }
    revealed.current = null;
    [
      ...(rows.current?.querySelectorAll<HTMLElement>(
        '[data-slot="composer-panel-row"]',
      ) ?? []),
    ]
      .find((row) => row.dataset.key === key)
      ?.focus();
  }, [expanded]);
  return (
    <div ref={rows} className="flex flex-col">
      {section.divider === true ? (
        <div className="my-[4px] h-px bg-border" />
      ) : null}
      {section.label === undefined ? null : (
        <div className={PANEL_HEADING_CLASS}>{section.label}</div>
      )}
      {section.note === undefined ? null : (
        <div className={NOTE_CLASS}>{section.note}</div>
      )}
      {section.content}
      {shown.map(renderRow)}
      {section.fold === undefined ? null : (
        <ShowAllButton
          row
          slot="composer-panel-show-all"
          total={section.items.length}
          limit={section.fold.limit}
          expanded={expanded}
          noun={section.fold.noun}
          className="min-h-menu-item rounded-lg px-[9px] max-sm:text-[15px]"
          onToggle={() => {
            revealed.current = expanded
              ? null
              : (section.items.find((item) => !shown.includes(item))?.key ??
                null);
            setExpanded(!expanded);
          }}
        />
      )}
    </div>
  );
}

/** A list keeps its unfolded state while the sections around it come and go. */
const sectionKey = (section: PanelSection, index: number): string | number =>
  section.label ?? index;

/**
 * The levels a phone has drilled into, by row key, read from the panes as they
 * are now so a level shows a pick made in it; a key no longer offered ends the path.
 */
function drillLevels(
  panes: PanelPane[],
  path: readonly string[],
): (PanelLevel & { stayOpen: boolean })[] {
  const levels: (PanelLevel & { stayOpen: boolean })[] = [];
  let sections = panes.flatMap((pane) => pane.sections);
  for (const key of path) {
    const item = sections
      .flatMap((section) => section.items)
      .find((candidate) => candidate.key === key);
    if (item?.level !== undefined) {
      levels.push({ ...item.level, stayOpen: true });
      sections = item.level.sections;
      continue;
    }
    const sub = item?.submenu;
    if (item === undefined || sub === undefined) {
      break;
    }
    const stayOpen = sub.stayOpen === true;
    sections = menuGroupsToSections(
      sub.groups,
      sub.onSelect,
      stayOpen,
      sub.value,
    );
    levels.push({ title: item.label, sections, stayOpen });
  }
  return levels;
}

/** A pane's filter field, its text kept by the field so that typing redraws the field alone. */
function PaneSearch({
  search,
}: {
  search: NonNullable<PanelPane['search']>;
}): React.JSX.Element {
  const text = useSearchQuery(search.value, search.onValueChange);
  return (
    <SearchField
      label={search.label}
      placeholder={search.placeholder}
      query={text}
      className="h-[34px]"
    />
  );
}

/**
 * A composer's floating panel: one or more panes of rows side by side, each row
 * committing a value or opening its second level. On a phone the same panes open
 * as a bottom sheet, one above the other, and a row with a second level drills
 * into it; a pick in a level that stays open returns to the level above.
 */
export function ComposerPanel({
  open,
  onClose,
  triggerRef,
  label,
  panes,
  side = 'bottom',
  align = 'start',
  focusInside = false,
  failure = null,
}: {
  open: boolean;
  onClose: () => void;
  triggerRef: React.RefObject<HTMLElement | null>;
  /** Accessible name of the panel. */
  label: string;
  panes: PanelPane[];
  side?: 'top' | 'bottom';
  align?: 'start' | 'end';
  /** See `Popover`'s: only for a panel whose first row merely changes a view. */
  focusInside?: boolean;
  /** Why the last pick was refused, under the last pane's rows and at every level of a phone's sheet. */
  failure?: string | null;
}): React.JSX.Element | null {
  const phone = useNarrowViewport();
  const [activeKey, setActiveKey] = React.useState<string | null>(null);
  const [drill, setDrill] = React.useState<readonly string[]>([]);
  const body = React.useRef<HTMLDivElement | null>(null);
  const sheetBody = React.useRef<HTMLDivElement | null>(null);
  const hover = useRowHoverGrace();
  const preview = usePreviewHover(body);
  const resetPreview = useLatestCallback(preview.reset, []);

  React.useEffect(() => {
    if (open && focusOnNothing(document.activeElement)) {
      sheetBody.current
        ?.querySelector<HTMLElement>('button:not(:disabled)')
        ?.focus({ preventScroll: true });
    }
  }, [open, drill]);

  React.useEffect(() => {
    if (!open) {
      setActiveKey(null);
      setDrill([]);
      resetPreview();
    }
  }, [open, resetPreview]);

  // The line moves the rows, and an open second level stays where its row was.
  React.useEffect(() => {
    setActiveKey(null);
  }, [failure]);

  const failureLine =
    failure === null ? null : (
      <ErrorText
        data-slot="composer-panel-failure"
        className="px-[9px] py-[6px] text-[12px]/[16px]">
        {failure}
      </ErrorText>
    );

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    const ends = event.key === 'Home' || event.key === 'End';
    if (!ends && event.key !== 'ArrowDown' && event.key !== 'ArrowUp') {
      return;
    }
    const from = event.target as HTMLElement;
    if (
      ends &&
      (from instanceof HTMLInputElement ||
        from.closest(MENU_PANEL_SELECTOR) !== null)
    ) {
      return;
    }
    const rows = [
      ...event.currentTarget.querySelectorAll<HTMLButtonElement>(
        FOCUSABLE_ROWS,
      ),
    ].filter((row) => row.closest('[inert]') === null);
    if (rows.length === 0) {
      return;
    }
    const at = rows.indexOf(document.activeElement as HTMLButtonElement);
    const step = event.key === 'ArrowDown' ? 1 : -1;
    const next = ends
      ? event.key === 'Home'
        ? 0
        : rows.length - 1
      : (at + step + rows.length) % rows.length;
    rows[next]?.focus();
    event.preventDefault();
  };

  if (phone) {
    const levels = drillLevels(panes, drill);
    const top = levels[levels.length - 1] ?? null;
    const sections =
      top === null ? panes.flatMap((pane) => pane.sections) : top.sections;
    const search =
      top === null
        ? panes.find((pane) => pane.search !== undefined)?.search
        : top.search;
    const renderRow = (item: PanelItem): React.JSX.Element => (
      <PanelRowView
        key={item.key}
        item={item}
        open={false}
        openKey={null}
        hover={null}
        preview={preview}
        onOpen={() => {
          if (
            open &&
            (item.submenu !== undefined || item.level !== undefined)
          ) {
            setDrill([...drill.slice(0, levels.length), item.key]);
          }
        }}
        onCloseSubmenu={() => undefined}
        onPicked={
          top?.stayOpen === true && item.action !== true
            ? () => setDrill(drill.slice(0, levels.length - 1))
            : onClose
        }
      />
    );
    return (
      <BottomSheet
        open={open}
        onClose={onClose}
        done
        title={top === null ? label : top.title}>
        <div
          ref={sheetBody}
          data-slot="composer-panel"
          className="flex flex-col p-[4px]">
          {top === null ? null : (
            <button
              type="button"
              data-slot="composer-panel-back"
              className={cn(ROW_CLASS, 'text-muted-foreground')}
              onClick={() => setDrill(drill.slice(0, levels.length - 1))}>
              ‹ Back
            </button>
          )}
          {search === undefined ? null : (
            <div className="mb-[4px] border-b border-border">
              <PaneSearch search={search} />
            </div>
          )}
          {sections.map((section, index) => (
            <PanelSectionView
              key={sectionKey(section, index)}
              section={section}
              renderRow={renderRow}
            />
          ))}
          {failureLine}
        </div>
      </BottomSheet>
    );
  }

  const renderPaneRow = (item: PanelItem): React.JSX.Element => (
    <PanelRowView
      key={item.key}
      item={item}
      open={activeKey === item.key}
      openKey={activeKey}
      hover={hover}
      preview={preview}
      onOpen={() => setActiveKey(item.key)}
      onCloseSubmenu={() => setActiveKey(null)}
      onPicked={onClose}
    />
  );

  return (
    <Popover
      open={open}
      onClose={onClose}
      triggerRef={triggerRef}
      side={side}
      align={align}
      anchor="viewport"
      focusInside={focusInside}
      label={label}
      className="flex items-stretch">
      <div ref={body} onKeyDown={onKeyDown} className="flex">
        {panes.map((pane, paneIndex) => {
          const divided = paneIndex > 0 && 'border-l border-border';
          const failed =
            paneIndex === panes.length - 1 ? failureLine : undefined;
          const scroller = (
            <div
              data-slot="composer-panel-pane"
              style={
                pane.follow === undefined ? { width: pane.width } : undefined
              }
              className={cn(
                'flex min-h-0 min-w-0 flex-col overflow-y-auto p-[4px]',
                pane.follow === undefined
                  ? ['flex-none', divided]
                  : 'w-full flex-1',
              )}>
              {pane.search === undefined ? null : (
                <div className="-mx-[4px] mb-[4px] border-b border-border px-[4px]">
                  <PaneSearch search={pane.search} />
                </div>
              )}
              {pane.sections.map((section, sectionIndex) => (
                <PanelSectionView
                  key={sectionKey(section, sectionIndex)}
                  section={section}
                  renderRow={renderPaneRow}
                />
              ))}
              {failed}
            </div>
          );
          if (pane.follow === undefined) {
            return <React.Fragment key={paneIndex}>{scroller}</React.Fragment>;
          }
          return (
            <div
              key={paneIndex}
              data-slot="composer-panel-follow"
              style={{ width: pane.width }}
              className={cn(
                'relative flex min-h-0 min-w-0 flex-none flex-col empty:hidden',
                divided,
              )}>
              {pane.follow(
                pane.sections.length === 0 && !failed ? null : scroller,
              )}
            </div>
          );
        })}
      </div>
    </Popover>
  );
}
