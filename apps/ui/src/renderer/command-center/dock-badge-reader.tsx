import { useMemo } from 'react';

import { threadDoneDismissalsOf } from '../chats/thread-done-context';
import { useSettingsNotices } from '../chats/use-settings-notices';
import { useWaitingItems } from '../chats/use-waiting-items';
import type { DaemonApis } from '../daemon-api';
import type { DaemonClient } from '../daemon-client';
import { useDockBadge } from '../notifications/use-dock-badge';
import {
  type CommandCenterShared,
  type CommandCenterSharedStore,
  useCommandCenterShared,
} from './command-center-shared';
import { useAttentionCards } from './use-attention-cards';
import { askingThreadsOf, useOpenRequests } from './use-open-requests';

const NO_TEAMS: readonly never[] = [];

interface DockBadgeReaderProps {
  apis: DaemonApis;
  client: DaemonClient | null;
}

/**
 * Counts the Inbox's cards for the Dock icon, drawing nothing. The command
 * center reads them only once it was opened and counts fewer while hidden, so
 * the icon needs a reading of its own; a shell that holds one hands it to
 * `useDockBadge` instead of mounting this.
 */
export function DockBadgeReader({
  store,
  ...props
}: DockBadgeReaderProps & {
  store: CommandCenterSharedStore;
}): React.JSX.Element | null {
  const shared = useCommandCenterShared(store);
  return shared === null ? null : <SharedReader shared={shared} {...props} />;
}

function SharedReader({
  apis,
  client,
  shared: { board, managerNotices },
}: DockBadgeReaderProps & { shared: CommandCenterShared }): null {
  const asking = useMemo(() => askingThreadsOf(board.cards), [board.cards]);
  const openRequests = useOpenRequests(apis, client, asking);
  const waiting = useWaitingItems(apis, client, true, null, NO_TEAMS);
  const notices = useSettingsNotices({
    apis,
    client,
    active: true,
    manager: managerNotices,
    onOpenMemoryConflicts: null,
  });
  const doneDismissals = useMemo(
    () => threadDoneDismissalsOf(managerNotices, null),
    [managerNotices],
  );
  useDockBadge(
    useAttentionCards({
      requests: openRequests.requests,
      requestsLoaded: openRequests.loaded,
      boardCards: board.cards,
      waiting,
      notices,
      noticesRead: managerNotices.read,
      doneDismissals,
    }),
  );
  return null;
}
