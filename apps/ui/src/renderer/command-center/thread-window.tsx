import { RotateCcw } from 'lucide-react';

import { FloatingWindow, type WindowRect } from '../components/floating-window';
import {
  ArchiveThreadIcon,
  useThreadArchive,
} from '../components/thread-archive';
import { ThreadHeadIcon, type ThreadIdentity } from '../components/thread-head';
import type { ThreadAttention } from '../components/thread-labels';
import { OpenInChatsIcon, ThreadCardHead } from './thread-card';
import { CARD_HEAD_HEIGHT } from './thread-card-layer';
import { type ThreadWindowEntry, threadWindowRect } from './thread-windows';

export interface ThreadWindowProps {
  entry: ThreadWindowEntry;
  identity: ThreadIdentity;
  attention: ThreadAttention;
  zIndex: number;
  remembered: boolean;
  resetSignal: number;
  renderChat: (runId: string) => React.ReactNode;
  onActivate: () => void;
  onPlaced: (rect: WindowRect) => void;
  onReset: () => void;
  onOpenInChats: () => void;
  onClose: () => void;
}

/** A thread's chat over the page, in a window of its own: the thread's head, then its chat. */
export function ThreadWindow({
  entry,
  identity,
  attention,
  zIndex,
  remembered,
  resetSignal,
  renderChat,
  onActivate,
  onPlaced,
  onReset,
  onOpenInChats,
  onClose,
}: ThreadWindowProps): React.JSX.Element {
  const archive = useThreadArchive(entry.runId);
  return (
    <FloatingWindow
      slot="command-center-thread-window"
      label={identity.title}
      title={
        <ThreadCardHead
          slot="thread-window"
          identity={identity}
          attention={attention}
          wrapTitle={false}
          className="min-w-0 flex-1"
        />
      }
      open
      headHeight={CARD_HEAD_HEIGHT}
      zIndex={zIndex}
      initialRect={(bounds) =>
        threadWindowRect(bounds, entry.anchor, entry.cascade)
      }
      resetSignal={resetSignal}
      focusSignal={entry.focusSeq}
      onActivate={onActivate}
      onPlaced={onPlaced}
      actions={
        <>
          <OpenInChatsIcon title={identity.title} onOpen={onOpenInChats} />
          {archive === null ? null : (
            <ArchiveThreadIcon title={identity.title} onArchive={archive} />
          )}
          {remembered ? (
            <ThreadHeadIcon
              slot="thread-window-reset-size"
              label="Reset the thread windows' size"
              title="Reset size"
              icon={<RotateCcw aria-hidden="true" />}
              onClick={onReset}
            />
          ) : null}
        </>
      }
      onClose={onClose}>
      {renderChat(entry.runId)}
    </FloatingWindow>
  );
}
