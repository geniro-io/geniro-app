import { useEffect, useState } from 'react';

import { PHONE_TOUCH_BAR_CLASS } from '../components/ui/touch-reach';
import { cn } from '../components/ui/utils';

/**
 * The chat list's header: its title, the list's one menu, and New chat on a
 * Mac; a phone has Search and the menu, and New chat is the page's pill. A
 * hairline stands under it while rows are scrolled beneath.
 */
export function ChatListHeader({
  list,
  leading,
  menu,
  hideControl,
  newChat,
  crowded = false,
}: {
  /** The scroller under the header. */
  list: React.RefObject<HTMLElement | null>;
  /** A control before the menu (the browser's chat search). */
  leading?: React.ReactNode;
  menu: React.ReactNode;
  /** Puts the whole column away; a phone's list has none. */
  hideControl?: React.ReactNode;
  newChat: React.ReactNode;
  /** The menu names several choices, so on a Mac the title gives them its room. */
  crowded?: boolean;
}): React.JSX.Element {
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const scroller = list.current;
    if (scroller === null) {
      return;
    }
    const read = (): void => setScrolled(scroller.scrollTop > 0);
    read();
    scroller.addEventListener('scroll', read, { passive: true });
    return () => scroller.removeEventListener('scroll', read);
  }, [list]);
  return (
    <div
      data-slot="chat-list-header"
      data-scrolled={scrolled || undefined}
      className={cn(
        'flex h-page-header shrink-0 items-center gap-[2px] border-b border-transparent pr-[8px] pl-[16px] transition-colors duration-fast ease-standard data-scrolled:border-border max-sm:h-[52px]',
        PHONE_TOUCH_BAR_CLASS,
      )}>
      <span
        className={cn(
          'shrink-0 pr-[8px] type-page-header text-foreground max-sm:type-phone-title',
          crowded && 'sm:sr-only',
        )}>
        Chats
      </span>
      <span
        className={cn(
          'flex min-w-0 flex-1 items-center justify-end gap-[2px]',
          crowded && 'sm:-ml-[6px]',
        )}>
        {leading}
        {menu}
        {hideControl}
        {newChat}
      </span>
    </div>
  );
}
