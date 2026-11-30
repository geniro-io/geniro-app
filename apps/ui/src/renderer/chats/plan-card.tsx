import { ListChecks } from 'lucide-react';

import {
  GALLERY_ACTION_CLASS,
  TranscriptCard,
  TranscriptCardBody,
  TranscriptCardFooter,
  TranscriptCardHeader,
  useCardLayout,
} from '../components/transcript-card';
import { Button } from '../components/ui/button';
import { cn } from '../components/ui/utils';
import { useOneShotVerdict } from './use-one-shot-verdict';
import { PHONE_BUTTON_CLASS } from './verdict-footer';
import { AnsweredReceipt } from './verdict-footer';
import {
  useVerdictNote,
  VerdictNoteEcho,
  VerdictNoteField,
} from './verdict-note';

/**
 * geniro's OWN plan-proposal tool.
 *
 * TWIN: `HOST_PLAN_TOOL` in `apps/daemon/src/v1/agents/chat.types.ts`. A bare
 * literal because nothing generated spans this seam — the name reaches the
 * renderer inside an `approval_request` payload, which is `z.unknown()` on the
 * wire by design.
 */
export const PROPOSE_PLAN = 'propose_plan';

/** One parsed step of a proposed plan. */
export interface ParsedPlanStep {
  title: string;
  detail: string | null;
}

/** A parsed plan, or null when the payload is not one. */
export interface ParsedPlan {
  title: string;
  steps: ParsedPlanStep[];
}

/**
 * Read a `propose_plan` request's input.
 *
 * The TWIN-PARSER convention: the daemon wrote this payload through
 * `readHostPlan`, and this reads it back independently rather than through a
 * generated type, because the item payload is untyped on the wire. So it is
 * written defensively even though the daemon has already validated — the two
 * are twins, not one function called twice, and a payload replayed from a
 * transcript an older daemon wrote must not crash the renderer.
 *
 * Null when nothing readable is there, which is what routes the card back to
 * the plain permission body rather than drawing an empty plan.
 */
export function readPlan(input: unknown): ParsedPlan | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return null;
  }
  const record = input as { title?: unknown; steps?: unknown };
  if (typeof record.title !== 'string' || record.title.length === 0) {
    return null;
  }
  if (!Array.isArray(record.steps)) {
    return null;
  }
  const steps: ParsedPlanStep[] = [];
  for (const entry of record.steps) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      continue;
    }
    const step = entry as { title?: unknown; detail?: unknown };
    if (typeof step.title !== 'string' || step.title.length === 0) {
      continue;
    }
    steps.push({
      title: step.title,
      detail:
        typeof step.detail === 'string' && step.detail.length > 0
          ? step.detail
          : null,
    });
  }
  return steps.length > 0 ? { title: record.title, steps } : null;
}

/**
 * A plan the agent proposes before doing the work: the steps, Approve/Reject,
 * and a note the user may send with either.
 *
 * The note is the part that earns this card over a prose plan in the
 * transcript. A bare "no" costs a round trip — the agent replies asking what
 * the user would rather have, and only then hears it — while "no: leave the
 * parser alone" redirects it in the same press. It is optional on purpose:
 * Approve with nothing typed is the common case and must stay one click.
 *
 * Once settled the card keeps the plan on screen with the verdict against it,
 * because a plan is what the rest of the conversation refers back to.
 */
export function PlanCard({
  plan,
  requester = null,
  verdict,
  verdictTime = null,
  note = null,
  expired,
  onRespond,
}: {
  plan: ParsedPlan;
  /** Who proposes the plan, as the card names it; absent, "Agent". */
  requester?: string | null;
  /** The verdict row's time, drawn on the receipt. */
  verdictTime?: string | null;
  /** null while pending; the user's decision once the verdict item arrived. */
  verdict: boolean | null;
  /** The words that decision carried, read back from the same verdict item. */
  note?: string | null;
  /** The turn ended before an answer — no verdict can apply anymore. */
  expired: boolean;
  onRespond: (allow: boolean, answer?: string) => void;
}): React.JSX.Element {
  const { sending, respond } = useOneShotVerdict(verdict, expired, onRespond);
  const { draft, setDraft, tooLong, send } = useVerdictNote(respond);
  const gallery = useCardLayout() === 'gallery';
  const card = (
    <TranscriptCard needsYou={verdict === null && !expired}>
      <TranscriptCardHeader
        icon={<ListChecks aria-hidden="true" />}
        title={`${requester ?? 'Agent'} proposes a plan`}
        meta={`${plan.steps.length} ${plan.steps.length === 1 ? 'step' : 'steps'}`}
      />
      {/* An ordered list, and semantically so: the order IS the plan, and a
          screen reader announcing "list of 4" over unordered rows would lose
          it. The numbers are drawn rather than left to the marker so they line
          up with the text of a step that wraps. */}
      <TranscriptCardBody className="flex flex-col gap-[8px]">
        <p className="m-0 font-medium break-words">{plan.title}</p>
        <ol className="m-0 flex list-none flex-col gap-[4px] p-0 text-[13px]">
          {plan.steps.map((step, index) => (
            <li key={index} className="flex gap-[9px] py-[3px]">
              <span
                aria-hidden="true"
                className="mt-[2px] flex size-[16px] shrink-0 items-center justify-center rounded-full bg-accent text-[10.5px] font-medium text-muted-foreground tabular-nums">
                {index + 1}
              </span>
              <span className="flex min-w-0 flex-col gap-[2px]">
                <span className="break-words">{step.title}</span>
                {step.detail === null ? null : (
                  <span className="text-[12.5px] break-words text-muted-foreground">
                    {step.detail}
                  </span>
                )}
              </span>
            </li>
          ))}
        </ol>
      </TranscriptCardBody>
      {expired && verdict === null ? (
        <TranscriptCardFooter>
          <p className="m-0 text-[12px] text-hint">
            ⏱ expired — the turn ended before an answer
          </p>
        </TranscriptCardFooter>
      ) : sending ? (
        <TranscriptCardFooter>
          <p className="m-0 text-[12px] text-hint">Sending…</p>
        </TranscriptCardFooter>
      ) : verdict === null ? (
        <TranscriptCardFooter className="flex-col items-stretch">
          <VerdictNoteField
            draft={draft}
            onChange={setDraft}
            tooLong={tooLong}
            placeholder="Optional — anything to change, or to keep in mind"
          />
          <div
            className={cn(
              'flex flex-wrap items-center gap-[8px]',
              gallery && 'justify-center',
            )}>
            <Button
              type="button"
              className={cn(
                PHONE_BUTTON_CLASS,
                gallery && GALLERY_ACTION_CLASS,
              )}
              onClick={() => send(true)}
              disabled={tooLong}>
              Approve plan
            </Button>
            <Button
              type="button"
              variant="destructive"
              className={gallery ? GALLERY_ACTION_CLASS : 'ml-auto'}
              onClick={() => send(false)}
              disabled={tooLong}>
              Decline
            </Button>
          </div>
        </TranscriptCardFooter>
      ) : (
        <TranscriptCardFooter className="flex-col items-stretch">
          <p
            className={cn(
              'm-0 text-[12px]',
              verdict ? 'text-success' : 'text-destructive',
            )}>
            {verdict ? '✓ approved' : '✗ rejected'}
          </p>
          <VerdictNoteEcho note={note} />
        </TranscriptCardFooter>
      )}
    </TranscriptCard>
  );
  if (verdict === null) {
    return card;
  }
  return (
    <AnsweredReceipt
      outcome={verdict}
      verb={verdict ? 'You approved' : 'You declined'}
      time={verdictTime}
      detail={plan.title}>
      {card}
    </AnsweredReceipt>
  );
}
