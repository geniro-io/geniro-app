import { useState } from 'react';

import { ThreadActionButton } from '../components/thread-head';
import {
  CardFootProvider,
  CardLayoutProvider,
} from '../components/transcript-card';

/** Opens the chat a card is about: the last press of every foot, so it stands in one place. */
export function OpenChatButton({
  slot,
  title,
  onOpen,
}: {
  slot: string;
  title: string;
  onOpen: () => void;
}): React.JSX.Element {
  return (
    <ThreadActionButton
      slot={`${slot}-go`}
      form="quiet"
      label={`Open ${title}`}
      title="Open this chat"
      onClick={onOpen}>
      Open chat
    </ThreadActionButton>
  );
}

/**
 * One card of the Needs you window: what it says scrolls, and its buttons stand
 * under it on the window's own foot. The card's own footer is drawn there
 * (`CardFootProvider`); `aside` follows it at the row's end. A card with
 * neither has no foot.
 */
export function AttentionFrame({
  aside,
  children,
}: {
  aside?: React.ReactNode;
  children: React.ReactNode;
}): React.JSX.Element {
  const [foot, setFoot] = useState<HTMLDivElement | null>(null);
  return (
    <CardLayoutProvider value="gallery">
      <div
        data-slot="attention-card-box"
        className="flex h-full min-h-0 w-full min-w-0 flex-col">
        <div
          data-slot="attention-card-body"
          className="flex min-h-0 flex-1 flex-col overflow-y-auto px-[12px] py-[10px] max-sm:px-[4px] max-sm:py-[6px] [&>*]:shrink-0">
          <CardFootProvider value={foot}>{children}</CardFootProvider>
        </div>
        <div
          data-slot="attention-card-foot"
          className="hidden shrink-0 items-end gap-[8px] border-t border-border px-[24px] py-[14px] has-[[data-slot=transcript-card-footer],button]:flex max-sm:px-[16px] max-sm:py-[10px]">
          <div
            ref={setFoot}
            className="flex min-h-control min-w-0 flex-1 flex-col justify-end gap-[8px] max-sm:min-h-touch"
          />
          {aside}
        </div>
      </div>
    </CardLayoutProvider>
  );
}
