import { useEffect } from 'react';

import type { WayBack } from '../components/came-from';
import { EmptyState } from '../components/empty-state';
import { LoadFailed } from '../components/load-state';
import { PageHeader } from '../components/page-header';
import { SECTION_HEADER_COLUMN } from '../components/section-header';
import { SideSheet } from '../components/side-sheet';
import { pushEscapeLayer } from '../components/ui/escape-layers';
import { useLatestCallback } from '../components/use-latest-callback';

/** Stands where a task's page would, for an address that names a card the board does not have. */
export function TaskMissing({
  what,
  failure,
  onRetry,
  list,
  cameFrom,
  active,
  phone,
  onClose,
}: {
  /** What the address was for, in the page's own word. */
  what: 'task' | 'initiative or task';
  /** Why it could not be looked up; null once it is known to be gone. */
  failure: string | null;
  onRetry: () => void;
  /** The list it goes back to, by name. */
  list: string;
  cameFrom: WayBack | null;
  /** The page is on screen: a hidden one answers no Escape. */
  active: boolean;
  phone: boolean;
  onClose: () => void;
}): React.JSX.Element {
  const close = useLatestCallback(onClose, []);
  useEffect(
    () => (active && !phone ? pushEscapeLayer({ close }) : undefined),
    [active, phone, close],
  );
  const title = failure === null ? 'Not found' : 'Not loaded';
  const body =
    failure !== null ? (
      <LoadFailed
        className="h-auto py-[96px]"
        what={`this ${what}`}
        message={failure}
        onRetry={onRetry}
      />
    ) : (
      <EmptyState
        className="py-[96px]"
        heading={`This ${what} no longer exists`}>
        It may have been deleted, or the link comes from another Mac.
      </EmptyState>
    );
  if (phone) {
    return (
      <SideSheet
        open
        onClose={onClose}
        title={null}
        label={title}
        placement="over"
        phoneBar={{ title }}>
        <div data-slot="task-missing">{body}</div>
      </SideSheet>
    );
  }
  return (
    <section
      data-slot="task-missing"
      aria-label={title}
      className="flex min-h-0 min-w-0 flex-1 flex-col">
      <PageHeader
        parents={[{ label: list, onPress: onClose }]}
        onBack={onClose}
        cameFrom={cameFrom}
        title={title}
        column={SECTION_HEADER_COLUMN}
      />
      <div className="min-h-0 flex-1 overflow-y-auto">{body}</div>
    </section>
  );
}
