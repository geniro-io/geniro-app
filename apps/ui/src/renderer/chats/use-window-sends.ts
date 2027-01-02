import { useRef, useState } from 'react';

import type { DaemonClient } from '../daemon-client';
import { type ComposerMemory, composerMemoryOf } from './composer-memory';
import { NEW_CHAT_DRAFT } from './screen/chats-shared';
import type { UnsentMessage } from './unsent-messages';
import { useMessageQueue } from './use-message-queue';
import { useNewChatPicks } from './use-new-chat-picks';
import { usePendingSends } from './use-pending-sends';

/**
 * What goes out from one window, held once however many chats stand in it: a
 * queue with two readers would send each message twice, and a draft with two
 * copies would lose one of them.
 */
export function useWindowSends({
  client,
  scope,
  stored = true,
}: {
  client: DaemonClient;
  scope: string | null;
  /** False for a surface that takes the page's, whose own stays unused. */
  stored?: boolean;
}) {
  const messageQueue = useMessageQueue({ persist: stored, scope });
  const [composerMemory] = useState((): ComposerMemory =>
    composerMemoryOf(client, scope),
  );
  const newChat = useNewChatPicks(composerMemory);
  const pendingSends = usePendingSends();
  /**
   * The new chats that were not made and are no longer in the new-chat box.
   * Their text goes back there on a press only, together with the place it was
   * written for: the box may be another project's by then.
   */
  const [unsentMessages, setUnsentMessages] = useState<
    readonly UnsentMessage[]
  >(() =>
    composerMemory.keptApart().map(([box, kept]) => ({
      ...kept,
      box,
      text: composerMemory.drafts.get(box)?.text ?? '',
    })),
  );
  /**
   * Counts the new chats begun on the new-chat page. Leaving that page, or
   * pressing New chat on it, ends the one there: its message, on its way or
   * refused, takes its box along, and what is written next is another chat's.
   */
  // After a reload the kept messages still hold their boxes: count past them.
  const [lastVisit] = useState(() =>
    Math.max(
      0,
      ...[...composerMemory.drafts.keys()]
        .filter((box) => box.startsWith(`${NEW_CHAT_DRAFT}:`))
        .map((box) => Number(box.slice(NEW_CHAT_DRAFT.length + 1))),
    ),
  );
  const newChatVisitRef = useRef(lastVisit);
  return {
    messageQueue,
    composerMemory,
    newChat,
    pendingSends,
    unsentMessages,
    setUnsentMessages,
    newChatVisitRef,
  };
}

export type WindowSends = ReturnType<typeof useWindowSends>;
