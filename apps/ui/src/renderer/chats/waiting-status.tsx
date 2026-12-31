import { MessageCircleQuestion } from 'lucide-react';

import { primaryKeys } from '../../shared/shortcuts';
import {
  ATTENTION_GROUP_LOOK,
  ATTENTION_GROUP_OF,
  attentionKindTint,
} from '../command-center/attention-kinds';
import { type InboxStore, needsYouOf } from '../command-center/inbox-store';
import { CARD_VERB, type InboxWait } from '../command-center/inbox-words';
import { stillLineOf } from '../command-center/still-working';
import { attentionSplitText } from '../command-center/use-attention-cards';
import {
  ATTENTION_CHIP_CLASS,
  ATTENTION_CHIP_ICON_CLASS,
} from '../components/attention-chip';
import { HoverPopover } from '../components/hover-popover';
import { useLiveValue } from '../components/live-value';
import { SourceMark } from '../components/source-mark';
import { Button } from '../components/ui/button';
import { Kbd } from '../components/ui/kbd';
import { PHONE_TOUCH_REACH_TIGHT_CLASS } from '../components/ui/touch-reach';
import { cn } from '../components/ui/utils';
import { formatRelativeTime } from './relative-time';
import { useMinuteNow } from './use-minute-clock';

/** The chord the status line names; `useNextWaitingShortcut` is its listener. */
export const NEXT_WAITING_KEYS = primaryKeys('next-waiting');

type WaitingStatusProps = { store: InboxStore } & (
  | { compact: true; onJump: () => void }
  | {
      compact?: false;
      onOpenThread: (runId: string) => void;
      /** Opens Needs you, on the card `key` names. */
      onOpenCard: (key: string | null) => void;
    }
);

function WaitRow({
  wait,
  onPress,
}: {
  wait: InboxWait;
  onPress: () => void;
}): React.JSX.Element {
  const { icon: Icon } = ATTENTION_GROUP_LOOK[ATTENTION_GROUP_OF[wait.kind]];
  const now = useMinuteNow();
  const age = wait.at === null ? null : formatRelativeTime(wait.at, now);
  const line =
    wait.still === null ? wait.line : stillLineOf(wait.still, wait.line);
  return (
    <li>
      <button
        type="button"
        data-slot="waiting-row"
        data-kind={wait.kind}
        aria-label={`${wait.title} ${CARD_VERB[wait.kind]}: ${line}${age === null ? '' : `, ${age}`}`}
        onClick={onPress}
        className="flex w-full cursor-pointer items-center gap-[10px] rounded-md px-[8px] py-[6px] text-left focus-outline-inset is-hover:bg-accent">
        <Icon
          aria-hidden="true"
          className={cn(
            attentionKindTint(wait.kind),
            'size-[14px] shrink-0 text-(--tint)',
          )}
        />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-[13px] leading-[18px] font-medium text-foreground">
            {wait.title}
          </span>
          <span className="truncate text-[12px] leading-[16px] text-muted-foreground">
            {line}
          </span>
        </span>
        {wait.startedFrom ? <SourceMark source={wait.startedFrom} /> : null}
        {age === null ? null : (
          <time
            dateTime={wait.at ?? undefined}
            className="shrink-0 text-[12px] text-muted-foreground tabular-nums">
            {age}
          </time>
        )}
      </button>
    </li>
  );
}

/**
 * The title bar's "N need you ⇧⌘J": how many things stand until the user deals
 * with them, the Inbox's own number. A hover or a press shows each of them, and
 * a press on a row opens its chat, or its card where no chat can answer it; the
 * chord goes to the most urgent. Nothing at all while nothing waits or the
 * number is not known. `compact` is the phone chat header's: the glyph and the
 * figure, with no chord a phone cannot press, and a press goes to the most
 * urgent.
 */
export function WaitingStatus(
  props: WaitingStatusProps,
): React.JSX.Element | null {
  const view = useLiveValue(props.store.view);
  const count = needsYouOf(view);
  if (count === null || count === 0) {
    return null;
  }
  const words = `${count} ${count === 1 ? 'needs' : 'need'} you`;
  const split = attentionSplitText(view.counts);
  const glyph = (
    <MessageCircleQuestion
      aria-hidden="true"
      className={cn('size-[14px] shrink-0', ATTENTION_CHIP_ICON_CLASS)}
    />
  );
  if (props.compact === true) {
    const act = 'Open the most urgent';
    return (
      <button
        type="button"
        data-slot="waiting-status"
        onClick={props.onJump}
        aria-label={`${words}: ${split}. ${act}`}
        title={`${split}. ${act}`}
        className={cn(
          'app-no-drag flex shrink-0 items-center rounded-lg',
          'h-[28px] gap-[4px] px-[6px] text-[13px]',
          PHONE_TOUCH_REACH_TIGHT_CLASS,
          // Stops short of the header's ⋯ button, whose own reach begins there.
          'max-sm:z-[1] max-sm:after:right-[-4px] max-sm:after:left-auto max-sm:after:translate-x-0',
          ATTENTION_CHIP_CLASS,
        )}>
        {glyph}
        <span data-slot="waiting-total" className="tabular-nums">
          {count}
        </span>
      </button>
    );
  }
  const { onOpenThread, onOpenCard } = props;
  return (
    <HoverPopover
      slot="waiting-status"
      className="app-no-drag shrink-0"
      label={`${words}: ${split}. Show what waits (${NEXT_WAITING_KEYS} goes round them)`}
      panelLabel="What needs you"
      triggerClassName={cn(
        'h-[24px] gap-[6px] rounded-lg px-[8px]',
        ATTENTION_CHIP_CLASS,
      )}
      panelClassName="app-no-drag w-max px-[6px] py-[6px]"
      trigger={
        <>
          {glyph}
          <span data-slot="waiting-total" className="tabular-nums">
            {words}
          </span>
          <Kbd aria-hidden="true">{NEXT_WAITING_KEYS}</Kbd>
        </>
      }>
      {(close) => (
        <div className="flex w-[360px] flex-col gap-[4px]">
          <ul
            data-slot="waiting-list"
            className="-mr-[6px] flex max-h-[min(360px,60vh)] list-none flex-col overflow-y-auto py-0 pr-[6px] pl-0">
            {view.waits.map((wait) => (
              <WaitRow
                key={wait.key}
                wait={wait}
                onPress={() => {
                  close();
                  if (wait.chatRunId === null) {
                    onOpenCard(wait.key);
                  } else {
                    onOpenThread(wait.chatRunId);
                  }
                }}
              />
            ))}
          </ul>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            data-slot="waiting-open-all"
            className="shrink-0 justify-start"
            onClick={() => {
              close();
              onOpenCard(null);
            }}>
            Open Needs you
          </Button>
        </div>
      )}
    </HoverPopover>
  );
}
