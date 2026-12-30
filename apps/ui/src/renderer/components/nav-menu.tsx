import { ChevronsLeft, ChevronsRight } from 'lucide-react';
import { useId, useRef } from 'react';

import { MENU_WIDTH } from '../../shared/contracts';
import { primaryKeys } from '../../shared/shortcuts';
import {
  type AppView,
  NAV_BOTTOM,
  NAV_TOP,
  type NavCounts,
  type NavDetails,
  type NavItem,
  NavRow,
  pagesWait,
  sectionOf,
  sectionPages,
} from './nav-rail';
import { Logo } from './logo';
import { TITLE_BAR_CONTROL } from './title-bar';
import { Expand } from './ui/expand';
import { FoldChevron } from './ui/fold-chevron';
import { cn } from './ui/utils';
import { usePersistedFlag } from './use-persisted-flag';

/**
 * A section and its pages under it. Folded, it still shows the page on show,
 * so the menu always says where the user is.
 */
function Section({
  item,
  view,
  counts,
  details,
  onNavigate,
  aimedAt,
}: {
  item: NavItem;
  view: AppView;
  aimedAt: AppView | null;
  counts: NavCounts;
  details: NavDetails;
  onNavigate: (view: AppView) => void;
}): React.JSX.Element {
  const [open, setOpen] = usePersistedFlag(
    `geniro:menu-open:${item.view}`,
    true,
  );
  const listId = useId();
  const list = useRef<HTMLUListElement | null>(null);
  const [, ...pages] = sectionPages(item.view);
  const hidden = open ? [] : pages.filter((page) => page.view !== view);
  const waits = pagesWait([item, ...hidden], counts, details);
  return (
    <li
      onKeyDown={(event) => {
        if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) {
          return;
        }
        const onPage = list.current?.contains(event.target as Node) === true;
        if (event.key === 'ArrowRight' && !onPage) {
          event.preventDefault();
          setOpen(true);
        } else if (event.key === 'ArrowLeft') {
          event.preventDefault();
          if (onPage) {
            event.currentTarget
              .querySelector<HTMLElement>(`[data-nav="${item.view}"]`)
              ?.focus();
          } else {
            setOpen(false);
          }
        }
      }}>
      <NavRow
        item={item}
        icon={item.pageIcon}
        current={view === item.view}
        aimedAt={aimedAt}
        leads={sectionOf(view) === item.view}
        count={waits.count}
        detail={waits.detail}
        onSelect={onNavigate}
        fold={
          <button
            type="button"
            data-nav-fold={item.view}
            aria-label={`${item.label} pages`}
            aria-expanded={open}
            aria-controls={listId}
            onClick={() => setOpen(!open)}
            className="grid h-full w-[26px] shrink-0 cursor-pointer place-items-center rounded-control text-hint transition-colors duration-fast ease-standard focus-outline-inset is-hover:text-foreground">
            <FoldChevron open={open} className="size-[14px]" />
          </button>
        }
      />
      <ul ref={list} id={listId}>
        {pages.map((page) => {
          const shown = !hidden.includes(page);
          return (
            <li key={page.view} aria-hidden={shown ? undefined : true}>
              <Expand open={shown}>
                <div className="pt-[2px]">
                  <NavRow
                    item={page}
                    icon={page.pageIcon}
                    current={view === page.view}
                    aimedAt={aimedAt}
                    nested
                    count={counts[page.view]}
                    detail={details[page.view]}
                    onSelect={onNavigate}
                  />
                </div>
              </Expand>
            </li>
          );
        })}
      </ul>
    </li>
  );
}

/**
 * The app's navigation at full width: each section a row, its pages under it
 * while it is open, Settings at the bottom.
 */
export function NavMenu({
  view,
  onNavigate,
  counts = {},
  details = {},
  foot,
  label = 'Main',
  aimedAt = null,
}: {
  view: AppView;
  onNavigate: (view: AppView) => void;
  /** What waits on the user, by page. */
  counts?: NavCounts;
  details?: NavDetails;
  /** Under Settings: the menu's own button where no title bar holds it. */
  foot?: React.ReactNode;
  label?: string;
  /** The section a press of the mouse goes to wherever it lies; null once it points at what is under it. */
  aimedAt?: AppView | null;
}): React.JSX.Element {
  const section = (item: NavItem): React.JSX.Element =>
    sectionPages(item.view).length > 1 ? (
      <Section
        key={item.view}
        item={item}
        view={view}
        aimedAt={aimedAt}
        counts={counts}
        details={details}
        onNavigate={onNavigate}
      />
    ) : (
      <li key={item.view}>
        <NavRow
          item={item}
          current={view === item.view}
          aimedAt={aimedAt}
          count={counts[item.view]}
          detail={details[item.view]}
          onSelect={onNavigate}
        />
      </li>
    );
  return (
    <nav
      aria-label={label}
      data-slot="nav-menu"
      className="flex shrink-0 flex-col overflow-y-auto bg-window px-[8px] pt-[8px] pb-[10px] [scrollbar-width:none]"
      style={{ width: MENU_WIDTH }}>
      <div className="mb-1 flex h-9 shrink-0 items-center px-[8px]">
        <Logo size="nav" />
      </div>
      <ul className="flex shrink-0 flex-col gap-[2px]">
        {NAV_TOP.map(section)}
      </ul>
      <ul className="mt-auto flex shrink-0 flex-col gap-[2px] pt-[2px]">
        {NAV_BOTTOM.map(section)}
        {foot === undefined ? null : <li>{foot}</li>}
      </ul>
    </nav>
  );
}

/** Folds the menu to the rail, or keeps it open beside the page: beside the window's buttons, or at the menu's foot where no title bar is drawn. */
export function MenuToggle({
  wide,
  onToggle,
  place,
  named = false,
  shortcut = false,
}: {
  wide: boolean;
  onToggle: () => void;
  place: 'title-bar' | 'foot';
  /** At the foot of the whole menu it stands as a row with its name. */
  named?: boolean;
  /** ⌘B does the same on the page on show. */
  shortcut?: boolean;
}): React.JSX.Element {
  const label = wide ? 'Collapse menu' : 'Keep menu open';
  const Icon = wide ? ChevronsLeft : ChevronsRight;
  return (
    <button
      type="button"
      data-slot="menu-toggle"
      data-nav="toggle"
      aria-label={label}
      aria-expanded={wide}
      title={shortcut ? `${label} (${primaryKeys('toggle-sidebar')})` : label}
      onClick={onToggle}
      className={cn(
        'flex shrink-0 cursor-pointer items-center',
        place === 'title-bar'
          ? cn(TITLE_BAR_CONTROL, 'size-[28px] justify-center')
          : cn(
              'rounded-control text-[13px] text-muted-foreground transition-colors duration-fast ease-standard focus-outline-inset is-hover:bg-foreground/5',
              named
                ? 'h-[30px] w-full gap-[9px] px-[8px]'
                : 'h-[36px] w-[56px] justify-center',
            ),
      )}>
      <Icon aria-hidden="true" className="size-[16px] shrink-0" />
      {named ? <span>{label}</span> : null}
    </button>
  );
}
