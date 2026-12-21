import { ChevronLeft } from 'lucide-react';

import { Button } from '../components/ui/button';
import { PHONE_TOUCH_TILE_CLASS } from '../components/ui/touch-reach';
import { cn } from '../components/ui/utils';

/**
 * The new-chat screen's layout: the heading, the where pill under it, the
 * composer box, then the fast actions and the saved configurations. On a phone
 * the heading and the rows above scroll and the composer docks at the bottom,
 * with the notice just above it.
 */
export function NewChatSetup({
  phone = false,
  onBack,
  where,
  composer,
  fastActions,
  configurations,
  notice,
  className,
}: {
  phone?: boolean;
  /** Phone: the way back to the chat list, from the page's own header. */
  onBack?: () => void;
  /** The where pill. */
  where: React.ReactNode;
  /** The composer box. */
  composer: React.ReactNode;
  /** The fast-action bar. */
  fastActions: React.ReactNode;
  /** The saved configurations. */
  configurations: React.ReactNode;
  /** A refusal or a note: drawn over the rows under the composer, so the centred column does not move (above the composer on a phone, where it docks). */
  notice?: React.ReactNode;
  className?: string;
}): React.JSX.Element {
  if (phone) {
    return (
      <div
        data-slot="new-chat-setup"
        data-phone
        className={cn('flex min-h-0 flex-1 flex-col', className)}>
        <header className="flex h-[52px] shrink-0 items-center gap-[4px] pr-[14px] pl-[6px]">
          {onBack === undefined ? null : (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className={PHONE_TOUCH_TILE_CLASS}
              aria-label="Back to chats"
              onClick={onBack}>
              <ChevronLeft aria-hidden="true" />
            </Button>
          )}
          <span className="text-[16px] font-semibold">New chat</span>
        </header>
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-[16px] pt-[8px]">
          <h2 className="mx-[4px] mt-[8px] mb-[14px] text-[24px] font-semibold tracking-[-0.015em]">
            What are we building?
          </h2>
          <div className="mx-[4px] flex">{where}</div>
          <div className="mt-[16px]">{fastActions}</div>
          {configurations}
        </div>
        <div className="mx-[10px] mb-[6px] shrink-0">
          {notice === undefined || notice === null ? null : (
            <div data-slot="new-chat-notice" className="pb-[8px]">
              {notice}
            </div>
          )}
          {composer}
        </div>
      </div>
    );
  }
  const hasNotice = notice !== undefined && notice !== null;
  return (
    <div
      data-slot="new-chat-setup"
      className={cn(
        'flex min-h-0 flex-1 flex-col items-center justify-center overflow-y-auto px-[24px] pb-[56px]',
        className,
      )}>
      <div className="w-[680px] max-w-full">
        <h2 className="mb-[10px] text-center text-[22px] font-semibold tracking-[-0.015em]">
          What are we building?
        </h2>
        <div className="mb-[18px] flex justify-center">{where}</div>
        {composer}
        {hasNotice ? (
          <div data-slot="new-chat-notice" className="relative h-0">
            <div className="absolute inset-x-0 top-0 z-10 rounded-lg bg-background">
              {notice}
            </div>
          </div>
        ) : null}
        <div className={cn('mt-[12px]', hasNotice && 'invisible')}>
          {fastActions}
        </div>
        {configurations}
      </div>
    </div>
  );
}
