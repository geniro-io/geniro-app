import { MANAGER_TITLE } from '../../command-center/card-view';
import { contentOf } from '../chats-split';
import { isSplitLayout, PANE_PLACE, type SplitPane } from '../split-pane';
import { HalvesDivider, HalvesStrip, SideDropZone } from '../split-parts';
import type { RunGroupsPart } from './use-run-groups';

/** What stands around the panes of the page: the second pane's place, the border between two halves, their names while one has no room, the terminal under both and the place a dragged chat is dropped on. */
export function SplitFurniture({
  split: { split, state, room, setHost, setDetailsPlace },
  runGroups,
  titleOf,
  asks,
  managerAsks,
  terminalSlotRef,
  listShown,
}: {
  split: SplitPane;
  runGroups: Pick<RunGroupsPart, 'drag' | 'dropOutsideList' | 'leaveSections'>;
  titleOf: (runId: string) => string;
  /** Whether a thread waits on the user. */
  asks: (runId: string) => boolean;
  managerAsks: boolean;
  terminalSlotRef?: (slot: HTMLElement | null) => void;
  listShown: boolean;
}): React.JSX.Element {
  const { drag, dropOutsideList, leaveSections } = runGroups;
  const pair = state.panes.length === 2;
  const dragged = drag?.kind === 'run' ? drag.id : null;
  return (
    <>
      {isSplitLayout(state) ? <div ref={setHost} className="contents" /> : null}
      {state.managerDetails ? (
        <div ref={setDetailsPlace} className="contents" />
      ) : null}
      {pair && !room.both ? (
        <HalvesStrip
          style={PANE_PLACE.strip}
          halves={state.panes.map((pane) => {
            const content = contentOf(state, pane);
            return {
              title:
                content.kind === 'manager'
                  ? MANAGER_TITLE
                  : content.kind === 'new'
                    ? 'New chat'
                    : titleOf(content.runId),
              shown: pane === state.active,
              asks:
                content.kind === 'manager'
                  ? managerAsks
                  : content.kind === 'chat' && asks(content.runId),
              onShow: () => split.goTo(pane),
            };
          })}
        />
      ) : null}
      {pair && room.left !== null && room.right !== null ? (
        <HalvesDivider
          left={room.left}
          room={room.left + room.right}
          onShare={split.setShare}
          style={PANE_PLACE.right}
        />
      ) : null}
      {pair ? (
        <div
          ref={terminalSlotRef}
          data-slot="terminal-under-both"
          style={PANE_PLACE.foot}
          className="min-w-0 shrink-0"
        />
      ) : null}
      {dragged !== null && split.paneOf(dragged) === null ? (
        <SideDropZone
          style={
            pair && room.both
              ? { ...PANE_PLACE.beside, width: '100%' }
              : isSplitLayout(state)
                ? { gridColumn: 'left / -1', gridRow: '1 / -1' }
                : { gridColumn: listShown ? '2 / -1' : '1 / -1' }
          }
          onEnter={leaveSections}
          onDropChat={() => {
            dropOutsideList();
            split.openBeside(dragged, 'right');
          }}
        />
      ) : null}
    </>
  );
}
