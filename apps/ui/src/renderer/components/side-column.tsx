import { PanelLeft } from 'lucide-react';

import { primaryKeys } from '../../shared/shortcuts';
import { Button } from './ui/button';
import { usePersistedFlag } from './use-persisted-flag';

/** The left columns the user can put away, each remembered on this device. */
export type SideColumn = 'chats' | 'tasks' | 'settings';

const NAMES: Record<SideColumn, string> = {
  chats: 'chat list',
  tasks: 'projects',
  settings: 'list of settings',
};

export function useSideColumnHidden(
  column: SideColumn,
): ReturnType<typeof usePersistedFlag> {
  return usePersistedFlag(`geniro:column-hidden:${column}`, false);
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
  return (
    <Button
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
