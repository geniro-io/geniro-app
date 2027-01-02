import { useMemo } from 'react';

import type { DaemonHandle } from '../../shared/contracts';
import { PanelResizeHandle, usePanelWidth } from '../components/panel-resize';
import { cn } from '../components/ui/utils';
import type { DaemonClient } from '../daemon-client';
import { Chats } from './Chats';
import type { HostedThread } from './hosted-thread';
import type { KnowledgeOpenTarget } from './knowledge-tool-row';

/**
 * A conversation docked under a page — the team builder's, a project page's:
 * the chat screen itself drawing one thread (`Chats` with `hosted`), in an
 * `<aside>` with a resize handle like the terminal panel. What the surface adds
 * to the header's ⋯ comes with the thread (`menuActions`).
 *
 * Once opened it stays MOUNTED while its page holds that subject and is only
 * HIDDEN when closed: unmounted, a turn still running when the dock was closed
 * would take its `working` report and its settle with it, so the page's
 * autosave would stay suspended and the agent's change would never be read
 * back.
 */
export function HostedChatDock({
  thread,
  label,
  panelName,
  storageKey = label,
  handle,
  client,
  hidden = false,
  active = true,
  fill = false,
  onOpenKnowledge,
}: {
  thread: HostedThread;
  /** What the dock is called to assistive tech, e.g. "Change Billing with chat". */
  label: string;
  /** What its resize control calls it, e.g. "team chat panel". */
  panelName: string;
  /** Where the dock's height is remembered; `fill` has none. */
  storageKey?: string;
  handle: DaemonHandle;
  client: DaemonClient;
  /** Closed by the user but still following its conversation — see above. */
  hidden?: boolean;
  /** Whether the page is on screen. */
  active?: boolean;
  /** Take the page's whole height, with no resize handle. */
  fill?: boolean;
  /** Take the app to one document; absent, the conversation offers no way to it. */
  onOpenKnowledge?: (target: KnowledgeOpenTarget) => void;
}): React.JSX.Element {
  const {
    width: height,
    minWidth,
    maxWidth,
    startResize,
    resizeTo,
  } = usePanelWidth({
    storageKey,
    defaultWidth: 420,
    minWidth: 240,
    maxWidth: 900,
    handleEdge: 'top',
  });
  // The same element while nothing it is given changes, so a render of the
  // surface around the dock does not redraw the whole conversation.
  const chats = useMemo(
    () => (
      <Chats
        client={client}
        handle={handle}
        active={active && !hidden}
        hosted={thread}
        onOpenKnowledge={onOpenKnowledge}
      />
    ),
    [client, handle, active, hidden, thread, onOpenKnowledge],
  );

  return (
    <aside
      hidden={hidden}
      className={cn(
        'relative flex flex-col',
        fill
          ? 'min-h-0 flex-1 bg-background'
          : 'shrink-0 border-t border-border bg-sidebar',
      )}
      style={fill ? undefined : { height }}
      aria-label={label}>
      {fill ? null : (
        <PanelResizeHandle
          edge="top"
          label={`Resize the ${panelName}`}
          onMouseDown={startResize}
          value={height}
          min={minWidth}
          max={maxWidth}
          onResize={resizeTo}
        />
      )}
      <div className="min-h-0 flex-1">{chats}</div>
    </aside>
  );
}
