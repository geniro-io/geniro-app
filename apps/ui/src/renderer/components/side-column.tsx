import { PanelLeft } from 'lucide-react';
import { useEffect, useRef } from 'react';

import { primaryKeys } from '../../shared/shortcuts';
import { type AppView, sectionOf, sectionPages } from './nav-rail';
import { Button } from './ui/button';
import { useNarrowViewport } from './use-narrow-viewport';
import { usePersistedFlag } from './use-persisted-flag';

/** The left columns the user can put away, each remembered on this device. */
export type SideColumn = 'chats' | 'tasks-menu' | 'agents-menu' | 'settings';

const NAMES: Record<SideColumn, string> = {
  chats: 'chat list',
  'tasks-menu': 'menu',
  'agents-menu': 'menu',
  settings: 'list of settings',
};

/** The column with the menu of `view`'s section; null for a section of one page. */
export function menuColumnOf(view: AppView): SideColumn | null {
  if (sectionPages(view).length < 2) {
    return null;
  }
  return sectionOf(view) === 'tasks' ? 'tasks-menu' : 'agents-menu';
}

export function useSideColumnHidden(
  column: SideColumn,
): ReturnType<typeof usePersistedFlag> {
  return usePersistedFlag(`geniro:column-hidden:${column}`, false);
}

/** The column whose other button takes the keyboard once it is drawn. */
let focusWanted: SideColumn | null = null;

/** Before a menu is put away or brought back: the button pressed goes with it, and its twin takes the focus. */
export function passColumnFocus(column: SideColumn): void {
  focusWanted = column;
}

/** Puts a left column away from its own header, and brings it back from the page's. */
export function SideColumnToggle({
  column,
  hidden,
  onChange,
  className,
}: {
  column: SideColumn;
  hidden: boolean;
  onChange: (hidden: boolean) => void;
  className?: string;
}): React.JSX.Element {
  const label = `${hidden ? 'Show' : 'Hide'} the ${NAMES[column]}`;
  const button = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    if (
      focusWanted === column &&
      button.current?.checkVisibility?.() !== false
    ) {
      focusWanted = null;
      button.current?.focus();
    }
  }, [column]);
  return (
    <Button
      ref={button}
      type="button"
      variant="ghost"
      size="icon"
      data-slot="side-column-toggle"
      aria-label={label}
      aria-expanded={!hidden}
      title={`${label} (${primaryKeys('toggle-sidebar')})`}
      className={className}
      onClick={() => onChange(!hidden)}>
      <PanelLeft aria-hidden="true" />
    </Button>
  );
}

/** First in the header of every page of a section with a menu: the button that brings the menu back while it is away. */
export function SectionLead({
  view,
}: {
  view: AppView;
}): React.JSX.Element | null {
  const column = menuColumnOf(view);
  const phone = useNarrowViewport();
  return column === null || phone ? null : <ShowMenu column={column} />;
}

function ShowMenu({
  column,
}: {
  column: SideColumn;
}): React.JSX.Element | null {
  const [hidden, setHidden] = useSideColumnHidden(column);
  return hidden ? (
    <SideColumnToggle
      column={column}
      hidden
      onChange={(next) => {
        passColumnFocus(column);
        setHidden(next);
      }}
    />
  ) : null;
}
