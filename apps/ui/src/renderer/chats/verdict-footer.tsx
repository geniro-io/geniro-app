import {
  GALLERY_ACTION_CLASS,
  ReceiptRow,
  TranscriptCardFooter,
  useCardLayout,
} from '../components/transcript-card';
import { Button } from '../components/ui/button';
import { cn } from '../components/ui/utils';
import { AnswerRefusalNote, ExpiredFoot } from './answer-refusal';
import { formatClockTime } from './relative-time';
import { HazardAck, type useHazardGate } from './text-hazard-gate';
import { useThreadOverride } from './thread-ui-memory';
import { VerdictNoteEcho } from './verdict-note';

/** The phone's full-width 44px press; a no-op above the phone breakpoint. */
export const PHONE_BUTTON_CLASS =
  'max-sm:h-touch max-sm:flex-1 max-sm:rounded-[11px] max-sm:px-[16px] max-sm:text-[15px]';

/**
 * The verdict footer of an approval card: the hazard tick, Approve, the
 * agent's own options and Deny, and the verdict line once the call is answered.
 * A permission card and a thread message share it, so Approve is gated the same
 * way on both. Approve is the one filled button; the options are tonal; the
 * refusal is quiet danger text at the far end of the row.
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
  primaryLabel = 'Approve',
  primaryDestructive = false,
  denyLabel = 'Deny',
  primaryUnavailable,
  keepFirst = false,
  denyInDangerInk = false,
  consequence,
}: {
  verdict: boolean | null;
  expired: boolean;
  sending: boolean;
  gate: ReturnType<typeof useHazardGate>;
  respond: (allow: boolean) => void;
  /**
   * The options the agent offers beside a one-time Approve. Approve and Deny
   * stay first and last: a one-time answer is the default, and what the agent
   * would remember sits between them, in its own words. An option that lets
   * the call run is gated on the hazard tick exactly as Approve is.
   */
  optionButtons?: React.ReactNode;
  /** A control about the card's own content (Show raw), drawn in the answer row beside Deny. */
  detailsButton?: React.ReactNode;
  /** Remarks drawn under the answer row. */
  notes?: React.ReactNode;
  /** The card's verdict, drawn once the call is answered: a {@link CardVerdict}. */
  verdictLine: React.ReactNode;
  /** The filled button's label: "Approve", or a card's own action ("Create project"). */
  primaryLabel?: string;
  /** Draws the filled button in the destructive kind ("Delete project"), and the refusal that keeps things quiet. */
  primaryDestructive?: boolean;
  /** The quiet refusal's label; a delete card's is "Keep". */
  denyLabel?: string;
  /** Stands in for the filled button, saying why it is not offered here (a phone's Mac-only settings). */
  primaryUnavailable?: string;
  /** For a change the user guards: keeping what is there is the filled button, accepting stands beside it. */
  keepFirst?: boolean;
  /** Keeps the refusal's danger ink on a phone too, where the other cards draw it plain. */
  denyInDangerInk?: boolean;
  /** What the filled button does, and what opens the card's long text, over the answer row: they stay on screen with the buttons while the card scrolls. */
  consequence?: React.ReactNode;
}): React.JSX.Element {
  const gallery = useCardLayout() === 'gallery';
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
      {/* Deny is never gated here — refusing a suspicious call must stay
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
        ) : primaryUnavailable === undefined ? (
          <Button
            type="button"
            variant={primaryDestructive ? 'solid-destructive' : undefined}
            className={cn(PHONE_BUTTON_CLASS, gallery && GALLERY_ACTION_CLASS)}
            disabled={gate.blocksApprove}
            onClick={() => respond(true)}>
            {primaryLabel}
          </Button>
        ) : (
          <p className="m-0 text-[12px] text-hint">{primaryUnavailable}</p>
        )}
        {optionButtons === undefined ? null : (
          <div
            data-slot="verdict-options"
            className="flex min-w-0 flex-wrap items-center gap-[8px] max-sm:order-2 max-sm:basis-full max-sm:flex-col max-sm:items-stretch">
            {optionButtons}
          </div>
        )}
        {detailsButton}
        {keepFirst ? null : (
          <Button
            type="button"
            variant={primaryDestructive ? 'ghost' : 'destructive'}
            className={cn(
              PHONE_BUTTON_CLASS,
              gallery && GALLERY_ACTION_CLASS,
              'ml-auto max-sm:order-1 max-sm:bg-accent',
              denyInDangerInk || 'max-sm:text-foreground',
            )}
            onClick={() => respond(false)}>
            {denyLabel}
          </Button>
        )}
      </div>
      {notes}
    </TranscriptCardFooter>
  );
}

/**
 * The foot of a card the user answered, which stays drawn whole: who did what
 * and when ("You approved · Saved as release-crew · 15:31"), the note they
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
  /** Whether it went through: the glyph and its colour. */
  outcome: boolean;
  /** "You approved", "You declined", "You answered", "You pressed". */
  verb: string;
  /** What came of it: "Saved as …", "Not saved — …", the option picked. */
  detail?: string | null;
  /** The verdict's time (ISO). */
  time?: string | null;
  /** The user's own words, sent with the verdict. */
  note?: string | null;
  children?: React.ReactNode;
}): React.JSX.Element {
  return (
    <div
      data-slot="card-verdict"
      data-outcome={outcome ? 'yes' : 'no'}
      aria-live="polite"
      className="flex w-full min-w-0 flex-col gap-[6px] border-t border-border/60 pt-[10px]">
      <ReceiptRow
        outcome={outcome ? 'yes' : 'no'}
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
 * "You approved · pnpm db:migrate" — that opens onto the card as it was. The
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
  /** "You approved", "You answered", "You declined", "You denied". */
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
      outcome={outcome ? 'yes' : 'no'}
      verb={verb}
      detail={detail}
      time={time ? formatClockTime(time) : undefined}
      open={open}
      onToggle={() => setPressed(!open)}>
      {children}
    </ReceiptRow>
  );
}
