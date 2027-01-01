import { TranscriptCardFooter } from '../components/transcript-card';
import { Button } from '../components/ui/button';
import { cn } from '../components/ui/utils';
import { AnswerRefusalNote } from './answer-refusal';
import { HazardAck, type useHazardGate } from './text-hazard-gate';
import { PHONE_BUTTON_CLASS } from './verdict-footer';
import { type useVerdictNote, VerdictNoteField } from './verdict-note';

type VerdictNote = ReturnType<typeof useVerdictNote>;
type HazardGate = ReturnType<typeof useHazardGate>;

/**
 * The note box and the two verdict buttons every team card ends with. Approve
 * is held by an unacknowledged hazard, a note too long to send, or
 * `approveHeld`; `approveHint` says why, in one line under the buttons.
 */
export function VerdictForm({
  note,
  gate,
  approveLabel,
  above = null,
  approveHeld = false,
  approveHint = null,
  approveBusy = false,
  declineHeld = false,
  declineLabel = 'Decline',
  declineVariant = 'destructive',
  placeholder = 'Optional — what to change, or why not',
}: {
  note: VerdictNote;
  gate: HazardGate;
  approveLabel: string;
  above?: React.ReactNode;
  approveHeld?: boolean;
  approveHint?: string | null;
  /** What an approval needs is still being prepared or sent. */
  approveBusy?: boolean;
  declineHeld?: boolean;
  declineLabel?: string;
  /** `secondary` for an answer that turns nothing down ("Not now"). */
  declineVariant?: 'destructive' | 'secondary';
  /** What the note box asks for. */
  placeholder?: string;
}): React.JSX.Element {
  return (
    <div className="flex flex-col gap-2">
      <AnswerRefusalNote />
      {above}
      <VerdictNoteField
        text={note.text}
        tooLong={note.tooLong}
        kept={note.kept}
        placeholder={placeholder}
      />
      {gate.hazards.gates ? (
        <HazardAck
          id={gate.ackId}
          checked={gate.acknowledged}
          onCheckedChange={gate.setAcknowledged}
        />
      ) : null}
      <TranscriptCardFooter className="px-0 pb-0">
        <Button
          type="button"
          className={PHONE_BUTTON_CLASS}
          onClick={() => note.send(true)}
          busy={approveBusy}
          disabled={note.tooLong || gate.blocksApprove || approveHeld}>
          {approveLabel}
        </Button>
        <Button
          type="button"
          variant={declineVariant}
          className={cn('ml-auto', PHONE_BUTTON_CLASS, 'max-sm:flex-none')}
          onClick={() => note.send(false)}
          disabled={note.tooLong || declineHeld}>
          {declineLabel}
        </Button>
        {approveHint === null ? null : (
          <p className="m-0 w-full text-xs text-muted-foreground">
            {approveHint}
          </p>
        )}
      </TranscriptCardFooter>
    </div>
  );
}
