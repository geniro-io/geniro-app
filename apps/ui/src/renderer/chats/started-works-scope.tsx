import {
  type ClaimedFinishes,
  ClaimedFinishesContext,
} from './claimed-finishes';
import { type StartGroups, StartGroupsContext } from './start-groups';
import {
  type StartGroupsLayout,
  StartGroupsLayoutContext,
} from './thread-starts-payload';
import { type WorkAsks, WorkAsksContext } from './work-asks';

/** What the rows of started chats read in a chat that starts them. */
export function StartedWorksScope({
  groups,
  layout,
  claimed,
  asks,
  children,
}: {
  groups: StartGroups;
  layout: StartGroupsLayout;
  claimed: ClaimedFinishes;
  /** Null in a chat that relays no other chat's requests. */
  asks: WorkAsks | null;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <StartGroupsContext.Provider value={groups}>
      <StartGroupsLayoutContext.Provider value={layout}>
        <ClaimedFinishesContext.Provider value={claimed}>
          <WorkAsksContext.Provider value={asks}>
            {children}
          </WorkAsksContext.Provider>
        </ClaimedFinishesContext.Provider>
      </StartGroupsLayoutContext.Provider>
    </StartGroupsContext.Provider>
  );
}
