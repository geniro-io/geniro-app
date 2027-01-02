import { PHONE_TOUCH_REACH_CLASS } from '../components/ui/touch-reach';
import { cn } from '../components/ui/utils';
import { splitName } from '../teams/member-person';
import type { AskedBack } from './asked-back-payload';
import {
  ClampedBlock,
  ClampedMarkdown,
  isLongMarkdown,
} from './clamped-markdown';

const WORDS_LINES = 4;
const REPLY_LINES = 6;
const TOGGLE_CLASS = cn(
  'text-[12px] max-sm:text-[13px]',
  PHONE_TOUCH_REACH_CLASS,
);

/** What the user asked instead of answering, and what the agent says to it, above the question they still have to answer. */
export function AskedBackNote({
  askedBack: { words, reply, by },
  requester,
  memoryKey,
}: {
  askedBack: AskedBack;
  /** Who the card says asks, which in another chat's card is the team: a member is named by `by`. */
  requester: string;
  /** Where Show full reply is remembered within the thread. */
  memoryKey?: string;
}): React.JSX.Element {
  return (
    <section
      data-slot="asked-back"
      className="flex min-w-0 flex-col gap-[12px] border-b border-border pb-[12px] text-[13px]">
      {words === null ? null : (
        <div className="min-w-0 text-muted-foreground">
          <p className="m-0 text-[12px] leading-[18px] text-hint">You asked</p>
          <ClampedBlock
            long={isLongMarkdown(words, WORDS_LINES)}
            lines={WORDS_LINES}
            slot="asked-back-words"
            toggleClassName={TOGGLE_CLASS}
            memoryKey={memoryKey && `${memoryKey}:words`}>
            <p className="m-0 wrap-anywhere whitespace-pre-wrap">{words}</p>
          </ClampedBlock>
        </div>
      )}
      <div className="min-w-0">
        <p className="m-0 text-[12px] leading-[18px] text-hint">
          {by === null ? requester : splitName(by).name}
        </p>
        <ClampedMarkdown
          text={reply}
          lines={REPLY_LINES}
          slot="asked-back-reply"
          className="text-[13px]"
          toggleClassName={TOGGLE_CLASS}
          memoryKey={memoryKey && `${memoryKey}:reply`}
          more="Show full reply"
        />
      </div>
    </section>
  );
}
