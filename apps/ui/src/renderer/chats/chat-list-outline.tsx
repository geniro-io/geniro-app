import { useRef } from 'react';

import { LoadingState } from '../components/load-state';
import { Skeleton } from '../components/ui/skeleton';
import { ChatListHeader } from './chat-list-header';

const ROW_WIDTHS = [
  ['w-[62%]', 'w-[80%]'],
  ['w-[74%]', 'w-[48%]'],
  ['w-[51%]', 'w-[88%]'],
  ['w-[68%]', 'w-[59%]'],
  ['w-[57%]', 'w-[72%]'],
  ['w-[79%]', 'w-[43%]'],
  ['w-[46%]', 'w-[83%]'],
  ['w-[65%]', 'w-[54%]'],
  ['w-[71%]', 'w-[76%]'],
  ['w-[54%]', 'w-[64%]'],
  ['w-[60%]', 'w-[86%]'],
  ['w-[77%]', 'w-[51%]'],
] as const;

/**
 * A phone's chat list before its chats are known: its title, and rows of its
 * own height. `waiting` is said once the wait has grown long.
 */
export function ChatListOutline({
  waiting,
  explanation,
}: {
  waiting: string | null;
  explanation: string | null;
}): React.JSX.Element {
  const list = useRef<HTMLDivElement | null>(null);
  return (
    <div
      data-slot="chat-list-outline"
      className="flex h-full min-h-0 flex-col bg-sidebar">
      <ChatListHeader list={list} menu={null} newChat={null} />
      <div
        ref={list}
        role="status"
        aria-label="Opening your chats"
        className="min-h-0 flex-1 overflow-hidden">
        {ROW_WIDTHS.map(([title, line]) => (
          <div
            key={title}
            className="flex h-[68px] items-center gap-[10px] px-[16px]">
            <Skeleton className="size-[16px] shrink-0 self-start mt-[17px]" />
            <div className="flex min-w-0 flex-1 flex-col gap-[9px]">
              <Skeleton className={title} />
              <Skeleton className={line} />
            </div>
          </div>
        ))}
      </div>
      <div className="flex min-h-[76px] shrink-0 flex-col items-center justify-center gap-[4px] px-[24px] text-center text-[13px] text-muted-foreground tabular-nums">
        {waiting === null ? null : (
          <LoadingState className="h-auto p-0 text-[13px]">
            {waiting}
          </LoadingState>
        )}
        {explanation === null ? null : <p>{explanation}</p>}
      </div>
    </div>
  );
}
