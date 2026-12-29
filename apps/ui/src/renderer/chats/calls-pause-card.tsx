import { TriangleAlert } from 'lucide-react';

import {
  TranscriptCard,
  TranscriptCardBody,
  TranscriptCardFooter,
} from '../components/transcript-card';
import { Button } from '../components/ui/button';
import { cn } from '../components/ui/utils';
import { AnswerRefusalNote, ExpiredFoot } from './answer-refusal';
import {
  type CardFold,
  cardFoldKey,
  SETTLED_LINE_CARD_CLASS,
  SettledCardHeader,
  settledSummary,
  useSettledFold,
} from './settled-fold';
import { useOneShotVerdict } from './use-one-shot-verdict';
import { CardVerdict, PHONE_BUTTON_CLASS } from './verdict-footer';

/**
 * The pause after many agent calls with no word from the user: go on for as
 * many again, or have the chat finish with what it has.
 */
export function CallsPauseCard({
  calls,
  verdict,
  verdictTime = null,
  expired,
  memoryKey,
  fold,
  onRespond,
}: {
  /** The calls made since the user last wrote. */
  calls: number;
  verdict: boolean | null;
  verdictTime?: string | null;
  expired: boolean;
  memoryKey?: string;
  fold?: CardFold;
  onRespond: (allow: boolean) => void | Promise<void>;
}): React.JSX.Element {
  const { sending, respond } = useOneShotVerdict(verdict, expired, (allow) =>
    onRespond(allow),
  );
  const settled = useSettledFold(cardFoldKey(memoryKey), verdict, fold);
  const pending = verdict === null && !expired;
  const counted = `${calls} calls since your message`;
  const choice = verdict === true ? 'Go on' : 'Finish without calls';
  return (
    <TranscriptCard
      needsYou={pending}
      className={cn(
        pending && 'bg-attention-soft',
        settled.collapsed && SETTLED_LINE_CARD_CLASS,
      )}>
      {settled.foldable ? (
        <SettledCardHeader
          fold={settled}
          outcome={verdict === true}
          summary={settledSummary('You pressed', choice)}
          time={verdictTime}
          icon={<TriangleAlert aria-hidden="true" />}
          title={counted}
        />
      ) : null}
      {settled.collapsed ? null : (
        <TranscriptCardBody className="flex items-start gap-[10px]">
          <TriangleAlert
            aria-hidden="true"
            className="mt-[3px] size-[14px] shrink-0 text-attention"
          />
          <p data-slot="calls-pause" className="m-0 min-w-0 break-words">
            <strong className="font-semibold">{counted}.</strong> The chat
            stopped calling agents until you say so.
          </p>
        </TranscriptCardBody>
      )}
      {settled.collapsed ? null : expired && verdict === null ? (
        <ExpiredFoot />
      ) : sending ? (
        <TranscriptCardFooter>
          <p className="m-0 text-[12px] text-hint">Sending…</p>
        </TranscriptCardFooter>
      ) : verdict !== null ? (
        <TranscriptCardFooter className="flex-col items-stretch">
          <CardVerdict
            outcome={verdict}
            verb="You pressed"
            detail={choice}
            time={verdictTime}
          />
        </TranscriptCardFooter>
      ) : (
        <TranscriptCardFooter className="flex-col items-stretch sm:pl-[36px]">
          <AnswerRefusalNote />
          <div className="flex flex-wrap items-center gap-[8px] max-sm:flex-col max-sm:items-stretch">
            <Button
              type="button"
              variant="secondary"
              className={PHONE_BUTTON_CLASS}
              onClick={() => respond(true)}>
              Go on
            </Button>
            <Button
              type="button"
              variant="ghost"
              className={PHONE_BUTTON_CLASS}
              onClick={() => respond(false)}>
              Finish without calls
            </Button>
          </div>
        </TranscriptCardFooter>
      )}
    </TranscriptCard>
  );
}
