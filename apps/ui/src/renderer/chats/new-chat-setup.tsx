import { ChevronLeft } from 'lucide-react';

import { Button } from '../components/ui/button';
import { PHONE_TOUCH_TILE_CLASS } from '../components/ui/touch-reach';
import { cn } from '../components/ui/utils';

/** The two pills, side by side where both fit whole, else one under the other. The agent's gives up its glyph and its effort. */
const PHONE_PILLS_CLASS =
  'flex max-w-full flex-wrap gap-x-[8px] gap-y-[10px] [&>*]:max-w-full [&>*]:min-w-0 [&_[data-slot=who-chip]]:shrink [&_[data-slot=who-chip]>.contents>:nth-child(n+3)]:hidden [&_[data-slot=who-chip]>svg:first-child]:hidden';

/**
 * The new-chat screen's layout: the question, the composer box, then the saved
 * setups. On a phone the question and the setups scroll and the composer docks
 * at the bottom, the place the chat starts in and who works just above it.
 */
export function NewChatSetup({
  phone = false,
  onBack,
  where = null,
  who = null,
  firstMessage = null,
  composer,
  setups,
  notice,
  note = null,
  unsent = null,
  className,
}: {
  phone?: boolean;
  /** Phone: the way back to the chat list, from the page's own header. */
  onBack?: () => void;
  /** Phone: the place's pill, over the composer; a Mac has it inside, as it has the next two. */
  where?: React.ReactNode;
  /** Phone: the pill saying who works, beside the place. */
  who?: React.ReactNode;
  /** Phone: who in a team gets the first message, where there is a choice. */
  firstMessage?: React.ReactNode;
  /** The composer box. */
  composer: React.ReactNode;
  /** The saved setups. */
  setups: React.ReactNode;
  /** A refusal or a note, right above the composer; on a Mac it stands over the question, so the centred column does not move. */
  notice?: React.ReactNode;
  /** One quiet line on what the start leaves behind: under the column on a Mac, over the pills on a phone, so the box stays where it is. */
  note?: React.ReactNode;
  /** The new chats that were not made, for as long as the user keeps them: in the free half above the centred column, which moves down only when they need more room than that (above the composer on a phone). */
  unsent?: React.ReactNode;
  className?: string;
}): React.JSX.Element {
  const hasNotice = notice !== undefined && notice !== null;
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
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-[16px] py-[8px]">
          <div className="my-auto flex flex-col gap-[24px]">
            <h2 className="m-0 text-center text-[24px] font-semibold tracking-[-0.015em]">
              What are we building?
            </h2>
            {setups}
          </div>
        </div>
        <div className="mx-[12px] mt-[8px] mb-[10px] shrink-0">
          {unsent === null ? null : <div className="pb-[8px]">{unsent}</div>}
          {hasNotice ? (
            <div data-slot="new-chat-notice" className="pb-[8px]">
              {notice}
            </div>
          ) : null}
          {note === null ? null : (
            <div
              data-slot="new-chat-note"
              className="px-[4px] pb-[8px] text-[14px]/[20px] text-muted-foreground">
              {note}
            </div>
          )}
          <div className="flex flex-col items-start gap-[8px] px-[4px] pb-[8px]">
            <div className={PHONE_PILLS_CLASS}>
              {where}
              {who}
            </div>
            {firstMessage}
          </div>
          {composer}
        </div>
      </div>
    );
  }
  return (
    <div
      data-slot="new-chat-setup"
      className={cn(
        'flex min-h-0 flex-1 flex-col items-center overflow-y-auto px-[24px] pb-[56px]',
        className,
      )}>
      <div className="w-[680px] max-w-full flex-1 basis-0">
        {unsent === null ? null : <div className="py-[16px]">{unsent}</div>}
      </div>
      <div className="w-[680px] max-w-full shrink-0">
        <h2
          className={cn(
            'mb-[18px] text-center text-[22px] font-semibold tracking-[-0.015em]',
            hasNotice && 'invisible',
          )}>
          What are we building?
        </h2>
        {hasNotice ? (
          <div data-slot="new-chat-notice" className="relative h-0">
            <div className="absolute inset-x-0 bottom-0 pb-[8px]">{notice}</div>
          </div>
        ) : null}
        {composer}
        <div className="mt-[14px]">{setups}</div>
        {note === null ? null : (
          <div data-slot="new-chat-note" className="relative h-0">
            <div className="absolute inset-x-0 top-0 pt-[12px] text-center text-[12px]/[16px] text-muted-foreground">
              {note}
            </div>
          </div>
        )}
      </div>
      <div className="flex-1 basis-0" />
    </div>
  );
}
