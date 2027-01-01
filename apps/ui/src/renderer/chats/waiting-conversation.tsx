import { LoadingState } from '../components/load-state';
import { Skeleton } from '../components/ui/skeleton';
import { cn } from '../components/ui/utils';
import { WaitingChatHeader } from './chat-header';

/**
 * A conversation on a phone before its rows arrive: grey where the messages
 * come, and under them, where the newest one will stand, the words saying what
 * is read.
 */
export function WaitingConversation({
  children,
  className,
  ...props
}: React.ComponentProps<'div'>): React.JSX.Element {
  return (
    <div
      data-slot="waiting-conversation"
      className={cn(
        'flex min-h-0 flex-1 flex-col justify-end gap-[24px] overflow-hidden',
        className,
      )}
      {...props}>
      <Skeleton
        variant="block"
        className="h-[44px] w-[62%] shrink-0 self-end"
      />
      <div className="flex shrink-0 flex-col gap-[10px]">
        <Skeleton className="w-[92%]" />
        <Skeleton className="w-full" />
        <Skeleton className="w-[54%]" />
      </div>
      <Skeleton
        variant="block"
        className="h-[44px] w-[44%] shrink-0 self-end"
      />
      <div className="flex shrink-0 flex-col gap-[10px]">
        <Skeleton className="w-full" />
        <Skeleton className="w-[78%]" />
      </div>
      <LoadingState className="h-auto shrink-0 animate-none justify-start p-0">
        {children}
      </LoadingState>
    </div>
  );
}

/** A whole chat on a phone before it is known: its header, its conversation and the place of its message box. */
export function WaitingChat(
  header: React.ComponentProps<typeof WaitingChatHeader>,
): React.JSX.Element {
  return (
    <>
      <WaitingChatHeader {...header} />
      <WaitingConversation className="px-[16px] pb-[74px]">
        Loading conversation…
      </WaitingConversation>
      <Skeleton
        variant="block"
        className="mx-[12px] mt-[8px] mb-[12px] h-[48px] shrink-0 rounded-[20px]"
      />
    </>
  );
}
