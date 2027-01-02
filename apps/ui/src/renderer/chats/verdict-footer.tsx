import { createContext, useContext } from 'react';

import {
  GALLERY_ACTION_CLASS,
  receiptOutcome,
  ReceiptRow,
  TranscriptCardFooter,
  useCardLayout,
} from '../components/transcript-card';
import { Button } from '../components/ui/button';
import { cn } from '../components/ui/utils';
import { AnswerRefusalNote, ExpiredFoot } from './answer-refusal';
import { formatClockTime } from './relative-time';
import { HazardAck, type useHazardGate } from './text-hazard-gate';
import { ANSWER_RAIL_CLASS } from './thread-receipt';
import { useThreadOverride } from './thread-ui-memory';
import { VerdictNoteEcho } from './verdict-note';

/** The phone's full-width 44px press; a no-op above the phone breakpoint. */
export const PHONE_BUTTON_CLASS =
  'max-sm:h-touch max-sm:flex-1 max-sm:rounded-[11px] max-sm:px-[16px] max-sm:text-[15px]';

/** Why a card can only be approved in another window, in place of its filled button; null where it can be here. */
export const ApprovedElsewhereContext = createContext<string | null>(null);

/**
 * The verdict footer of a card that waits: the hazard tick, the one filled
 * button, what the agent would remember, the refusal beside them, and at
 * the row's far end what is no answer, the details, then the verdict line once
 * it is answered. A permission card and a thread
 * message share it, so Allow is gated the same way on both.
 */
export function VerdictFooter({
  verdict,
  expired,
  sending,
  gate,
  respond,
  optionButtons,
  detailsButton,
  notes,
  verdictLine,
  primaryLabel = 'Allow',
  primaryDestructive = false,
  denyLabel = 'Don’t allow',
  primaryUnavailable,
  keepFirst = false,
  consequence,
}: {
  verdict: boolean | null;
  expired: boolean;
  sending: boolean;
  gate: ReturnType<typeof useHazardGate>;
  respond: (allow: boolean) => void;
  /**
   * The options the agent offers beside a one-time Allow. Allow and the refusal
   * stay first and last: a one-time answer is the default, and what the agent
   * would remember sits between them. An option that lets the call run is gated
   * on the hazard tick exactly as Allow is.
   */
  optionButtons?: React.ReactNode;
  /** A control about the card's own content (Show details), drawn at the answer row's far end. */
  detailsButton?: React.ReactNode;
  /** Remarks drawn under the answer row. */
  notes?: React.ReactNode;
  /** The card's verdict, drawn once the call is answered: a {@link CardVerdict}. */
  verdictLine: React.ReactNode;
  /** The filled button's label: "Allow", or a card's own action ("Create project"). */
  primaryLabel?: string;
  /** Draws the filled button in the destructive kind ("Delete project"), and the refusal that keeps things quiet. */
  primaryDestructive?: boolean;
  /** The refusal's label; a delete card's is "Keep". */
  denyLabel?: string;
  /** Stands in for the filled button, saying why it is not offered here (a phone's Mac-only settings). */
  primaryUnavailable?: string;
  /** For a change the user guards: keeping what is there is the filled button, accepting stands beside it. */
  keepFirst?: boolean;
  /** What the filled button does, and what opens the card's long text, over the answer row: they stay on screen with the buttons while the card scrolls. */
  consequence?: React.ReactNode;
}): React.JSX.Element {
  const gallery = useCardLayout() === 'gallery';
  const unavailable =
    useContext(ApprovedElsewhereContext) ?? primaryUnavailable;
  if (expired && verdict === null) {
    return <ExpiredFoot />;
  }
  if (sending) {
    return (
      <TranscriptCardFooter>
        <p className="m-0 text-[12px] text-hint">Sending…</p>
      </TranscriptCardFooter>
    );
  }
  if (verdict !== null) {
    return (
      <TranscriptCardFooter className="flex-col items-stretch">
        {verdictLine}
      </TranscriptCardFooter>
    );
  }
  return (
    <TranscriptCardFooter className="flex-col items-stretch">
      <AnswerRefusalNote />
      {/* The refusal is never gated here — refusing a suspicious call must stay
          one click, on the same rule the question card's arity warning
          follows: only the button that COMMITS needs a second thought. */}
      {gate.hazards.gates ? (
        <div className="flex">
          <HazardAck
            id={gate.ackId}
            checked={gate.acknowledged}
            onCheckedChange={gate.setAcknowledged}
          />
        </div>
      ) : null}
      {consequence === undefined || consequence === null ? null : (
        <div
          data-slot="verdict-consequence"
          className="text-xs text-muted-foreground">
          {consequence}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-[8px]">
        {keepFirst ? (
          <>
            <Button
              type="button"
              className={cn(
                PHONE_BUTTON_CLASS,
                gallery && GALLERY_ACTION_CLASS,
              )}
              onClick={() => respond(false)}>
              {denyLabel}
            </Button>
            <Button
              type="button"
              variant="secondary"
              className={cn(
                PHONE_BUTTON_CLASS,
                gallery && GALLERY_ACTION_CLASS,
              )}
              disabled={gate.blocksApprove}
              onClick={() => respond(true)}>
              {primaryLabel}
            </Button>
          </>
        ) : unavailable === undefined ? (
          <Button
            type="button"
            variant={primaryDestructive ? 'solid-destructive' : undefined}
            className={cn(PHONE_BUTTON_CLASS, gallery && GALLERY_ACTION_CLASS)}
            disabled={gate.blocksApprove}
            onClick={() => respond(true)}>
            {primaryLabel}
          </Button>
        ) : (
          <p className="m-0 text-[12px] text-hint">{unavailable}</p>
        )}
        {optionButtons === undefined ? null : (
          <div
            data-slot="verdict-options"
            className="flex min-w-0 flex-wrap items-center gap-[8px] max-sm:order-2 max-sm:basis-full max-sm:flex-col max-sm:items-stretch">
            {optionButtons}
          </div>
        )}
        {keepFirst ? null : (
          <Button
            type="button"
            variant="secondary"
            className={cn(
              PHONE_BUTTON_CLASS,
              gallery && GALLERY_ACTION_CLASS,
              'max-sm:order-1',
            )}
            onClick={() => respond(false)}>
            {denyLabel}
          </Button>
        )}
        <div
          data-slot="verdict-asides"
          className="ml-auto flex flex-wrap items-center gap-[8px] empty:hidden max-sm:order-3 max-sm:ml-0 max-sm:basis-full max-sm:[&>*]:flex-1">
          {detailsButton}
        </div>
      </div>
      {notes}
    </TranscriptCardFooter>
  );
}

/** True inside a card whose head already says what the user answered and when, so its foot says only the rest. */
export const VerdictAboveContext = createContext(false);

/**
 * The foot of a card the user answered, which stays drawn whole: who did what
 * and when ("You allowed · Saved as release-crew · 15:31"), the note they
 * typed, and whatever the card offers after the answer (Open team, why it was
 * not saved).
 */
export function CardVerdict({
  outcome,
  verb,
  detail = null,
  time = null,
  note = null,
  children,
}: {
  /** Whether it went through, null when the card closed with no answer: the glyph and its colour. */
  outcome: boolean | null;
  /** "You allowed", "You skipped", "You answered", "You pressed". */
  verb: string;
  /** What came of it: "Saved as …", "Not saved — …", the option picked. */
  detail?: string | null;
  /** The verdict's time (ISO). */
  time?: string | null;
  /** The user's own words, sent with the verdict. */
  note?: string | null;
  children?: React.ReactNode;
}): React.JSX.Element | null {
  const saidAbove = useContext(VerdictAboveContext);
  if (saidAbove) {
    const wrote = note === null || note.trim() === '' ? null : note;
    return detail === null &&
      wrote === null &&
      children === undefined ? null : (
      <div
        data-slot="card-verdict"
        data-outcome={receiptOutcome(outcome)}
        className="flex w-full min-w-0 flex-col gap-[6px]">
        {detail === null ? null : (
          <p className="m-0 text-[13px] leading-5 wrap-anywhere text-muted-foreground">
            {detail}
          </p>
        )}
        {wrote === null ? null : (
          <p data-slot="verdict-words" className={cn('m-0', ANSWER_RAIL_CLASS)}>
            {wrote}
          </p>
        )}
        {children}
      </div>
    );
  }
  return (
    <div
      data-slot="card-verdict"
      data-outcome={receiptOutcome(outcome)}
      aria-live="polite"
      className="flex w-full min-w-0 flex-col gap-[6px] border-t border-border/60 pt-[10px]">
      <ReceiptRow
        outcome={receiptOutcome(outcome)}
        verb={verb}
        detail={
          detail === null ? undefined : <span title={detail}>{detail}</span>
        }
        time={time ? formatClockTime(time) : undefined}
      />
      <VerdictNoteEcho note={note} />
      {children}
    </div>
  );
}

/**
 * A plain tool permission the user answered, drawn as its receipt: one line —
 * "You allowed · pnpm db:migrate" — that opens onto the card as it was. The
 * tool row under it already shows the same call, so nothing is lost closed.
 */
export function AnsweredReceipt({
  outcome,
  verb,
  detail,
  time,
  memoryKey,
  children,
}: {
  outcome: boolean;
  /** "You allowed", "You answered", "You didn’t allow". */
  verb: string;
  detail: string | null;
  /** The verdict's time (ISO), drawn at the receipt's right end. */
  time?: string | null;
  /** Where the reader's press is remembered within the thread; absent, it is kept by the card alone. */
  memoryKey?: string;
  children: React.ReactNode;
}): React.JSX.Element {
  const [pressed, setPressed] = useThreadOverride(memoryKey);
  const open = pressed ?? false;
  return (
    <ReceiptRow
      outcome={receiptOutcome(outcome)}
      verb={verb}
      detail={detail}
      time={time ? formatClockTime(time) : undefined}
      open={open}
      onToggle={() => setPressed(!open)}>
      {children}
    </ReceiptRow>
  );
}
