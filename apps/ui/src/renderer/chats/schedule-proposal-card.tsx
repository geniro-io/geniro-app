import { CalendarClock } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import {
  TranscriptCard,
  TranscriptCardBody,
} from '../components/transcript-card';
import { Button } from '../components/ui/button';
import { PHONE_TOUCH_REACH_CLASS } from '../components/ui/touch-reach';
import { cn } from '../components/ui/utils';
import { useNarrowViewport } from '../components/use-narrow-viewport';
import { openSchedule } from './open-schedule';
import {
  proposalTitle,
  scheduleChanges,
  type ScheduleField,
  scheduleFields,
  type ScheduleProposal,
  type ScheduleProposalAction,
} from './schedule-proposal-payload';
import {
  type CardFold,
  SETTLED_LINE_CARD_CLASS,
  SettledCardHeader,
  settledSummary,
  useSettledFold,
} from './settled-fold';
import { readProposalOutcome } from './team-proposal-payload';
import { HazardWarning, useHazardGate } from './text-hazard-gate';
import { useOneShotVerdict } from './use-one-shot-verdict';
import { CardVerdict, VerdictFooter } from './verdict-footer';
import { useVerdictNote, VerdictNoteField } from './verdict-note';

function Row({
  ref,
  label,
  action,
  children,
}: {
  ref?: React.Ref<HTMLDivElement>;
  label: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <div
      ref={ref}
      className="grid scroll-mt-[10px] grid-cols-[6rem_1fr] gap-2 text-xs">
      {action === undefined ? (
        <span className="text-muted-foreground">{label}</span>
      ) : (
        <div className="flex flex-col items-start self-start">
          <span className="text-muted-foreground">{label}</span>
          {action}
        </div>
      )}
      <div className="min-w-0 break-words">{children}</div>
    </div>
  );
}

function PromptText({
  text,
  open,
}: {
  text: string;
  open: boolean;
}): React.JSX.Element {
  return (
    <p
      className={
        open
          ? 'm-0 whitespace-pre-wrap'
          : 'm-0 line-clamp-2 whitespace-pre-wrap'
      }>
      {text}
    </p>
  );
}

interface ActionWords {
  primary: string;
  deny: string;
  declined: string;
  applied: string;
}

const CHANGE_WORDS: ActionWords = {
  primary: 'Approve',
  deny: 'Reject',
  declined: 'You declined',
  applied: 'Applied',
};

function wordsOf(action: ScheduleProposalAction): ActionWords {
  switch (action) {
    case 'delete':
      return {
        primary: 'Delete schedule',
        deny: 'Keep',
        declined: 'You kept',
        applied: 'Deleted',
      };
    case 'run_now':
      return { ...CHANGE_WORDS, primary: 'Run now', applied: 'Run requested' };
    default:
      return CHANGE_WORDS;
  }
}

function consequenceOf({ action, proposed }: ScheduleProposal): string | null {
  if (action === 'delete') {
    return 'Its past chats and branches stay. The schedule itself cannot be restored.';
  }
  if (action === 'run_now') {
    const starts = 'Starts a new chat within about 20 seconds.';
    return proposed.enabled && proposed.repeat.kind !== 'manual'
      ? `${starts} The next scheduled run does not move.`
      : starts;
  }
  return null;
}

/**
 * The approval card of an agent's change to a schedule: the schedule as it
 * would be after Approve, for an update only the fields that change, before
 * and after, and for a delete or a run now the schedule as it is. Only the
 * filled button carries it out. Edit… opens the Scheduled page and leaves the
 * card standing.
 */
export function ScheduleProposalCard({
  proposal,
  requester = null,
  verdict,
  verdictTime = null,
  answer,
  outcome,
  expired,
  foldKey,
  fold,
  headline,
  onRespond,
  onEdit = openSchedule,
}: {
  proposal: ScheduleProposal;
  requester?: string | null;
  verdict: boolean | null;
  verdictTime?: string | null;
  answer: string | null;
  outcome: unknown;
  expired: boolean;
  foldKey?: string;
  fold?: CardFold;
  headline?: React.ReactNode;
  onRespond: (allow: boolean, answer?: string) => void | Promise<void>;
  onEdit?: (scheduleId: string | null) => void;
}): React.JSX.Element {
  const { sending, respond } = useOneShotVerdict(verdict, expired, onRespond);
  const { text, tooLong, kept, send } = useVerdictNote(respond, foldKey);
  const [promptOpen, setPromptOpen] = useState(false);
  const phone = useNarrowViewport();
  const { action, proposed, before } = proposal;
  const changes =
    action === 'update' && before !== null
      ? scheduleChanges(before, proposed)
      : null;
  const gate = useHazardGate(
    `${proposed.name} ${proposed.prompt} ${before?.name ?? ''} ${before?.prompt ?? ''}`.replace(
      /[\n\t\r]/g,
      ' ',
    ),
  );
  const notApplied =
    verdict === true && readProposalOutcome(outcome)?.kind === 'not-saved';
  const words = wordsOf(action);
  const actsAsItStands = action === 'delete' || action === 'run_now';
  const waiting = verdict === null && !expired;
  const promptRow = useRef<HTMLDivElement>(null);
  const bringsPrompt = promptOpen && phone && waiting;
  useEffect(() => {
    if (bringsPrompt) {
      promptRow.current?.scrollIntoView({ block: 'start' });
    }
  }, [bringsPrompt]);
  const after =
    action === 'pause' || action === 'resume' ? (
      <Row label="After">
        {action === 'pause' ? 'Paused' : 'Running on its repeat'}
      </Row>
    ) : null;
  const consequence = after ?? consequenceOf(proposal);
  const showsPrompt =
    changes === null || changes.some((change) => change.key === 'prompt');
  const verb = verdict ? 'You approved' : words.declined;
  const result = notApplied ? 'Not applied' : verdict ? words.applied : null;
  const detail = notApplied
    ? [result, answer].filter((part) => part !== null).join(' — ')
    : result;
  // The answer of a change that could not be applied is the reason, not the user's words.
  const note = notApplied ? null : answer;
  const settledFold = useSettledFold(foldKey, verdict, fold);
  const fields: ScheduleField[] = scheduleFields(proposed);
  const worked = verdict === true && !notApplied;
  const promptToggle = (
    <button
      type="button"
      className={cn(
        'text-xs font-normal text-primary hover:underline',
        PHONE_TOUCH_REACH_CLASS,
      )}
      onClick={() => setPromptOpen((current) => !current)}>
      {promptOpen ? 'Show less' : 'Show more'}
    </button>
  );
  return (
    <TranscriptCard
      data-slot="schedule-proposal-card"
      needsYou={verdict === null && !expired}
      className={cn(settledFold.collapsed && SETTLED_LINE_CARD_CLASS)}>
      {headline}
      <SettledCardHeader
        fold={settledFold}
        outcome={worked}
        summary={
          phone ? (result ?? verb) : settledSummary(verb, detail, proposed.name)
        }
        summaryWhole={phone}
        note={note}
        time={verdictTime}
        icon={<CalendarClock aria-hidden />}
        title={proposalTitle(action)}
      />
      {settledFold.collapsed ? null : (
        <>
          <TranscriptCardBody className="flex min-w-0 flex-col gap-[10px]">
            <HazardWarning hazards={gate.hazards} subject="this schedule" />
            <div className="flex flex-col gap-1.5">
              <Row label="Project">{proposal.projectName}</Row>
              {changes === null ? (
                fields.map((field) => (
                  <Row
                    key={field.key}
                    ref={field.key === 'prompt' ? promptRow : undefined}
                    label={field.label}
                    action={
                      field.key === 'prompt' && !waiting
                        ? promptToggle
                        : undefined
                    }>
                    {field.key === 'prompt' ? (
                      <PromptText text={field.value} open={promptOpen} />
                    ) : (
                      field.value
                    )}
                  </Row>
                ))
              ) : (
                <>
                  <Row label="Schedule">{proposed.name}</Row>
                  {changes.length === 0 ? (
                    <Row label="Changes">Nothing differs from now.</Row>
                  ) : (
                    changes.map((change) => (
                      <Row
                        key={change.key}
                        ref={change.key === 'prompt' ? promptRow : undefined}
                        label={change.label}
                        action={
                          change.key === 'prompt' && !waiting
                            ? promptToggle
                            : undefined
                        }>
                        {change.key === 'prompt' ? (
                          <>
                            <span className="text-muted-foreground">Was</span>
                            <PromptText
                              text={change.before}
                              open={promptOpen}
                            />
                            <span className="text-muted-foreground">Now</span>
                            <PromptText text={change.after} open={promptOpen} />
                          </>
                        ) : (
                          <>
                            <span className="text-muted-foreground line-through">
                              {change.before}
                            </span>{' '}
                            → <span>{change.after}</span>
                          </>
                        )}
                      </Row>
                    ))
                  )}
                </>
              )}
              {waiting ? null : after}
            </div>
          </TranscriptCardBody>
          <VerdictFooter
            verdict={verdict}
            expired={expired}
            sending={sending}
            gate={gate}
            respond={send}
            primaryLabel={words.primary}
            primaryDestructive={action === 'delete'}
            denyLabel={words.deny}
            consequence={
              consequence === null && !showsPrompt ? undefined : (
                <div className="flex min-h-[24px] items-center gap-[12px]">
                  {consequence === null ? null : (
                    <div className="min-w-0 max-sm:flex-1">{consequence}</div>
                  )}
                  {showsPrompt ? promptToggle : null}
                </div>
              )
            }
            optionButtons={
              actsAsItStands ? undefined : (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => onEdit(proposal.scheduleId)}>
                  Edit…
                </Button>
              )
            }
            notes={
              <VerdictNoteField
                text={text}
                tooLong={tooLong}
                kept={kept}
                placeholder={
                  requester === null
                    ? 'Optional — a note for the agent'
                    : `Optional — a note for ${requester}`
                }
              />
            }
            verdictLine={
              <CardVerdict
                outcome={worked}
                verb={verb}
                detail={result}
                time={verdictTime}
                note={note}>
                {notApplied && answer !== null ? (
                  <p
                    data-slot="schedule-not-applied-reason"
                    className="m-0 rounded-md bg-destructive-soft px-2.5 py-1.5 text-xs break-words text-destructive first-letter:uppercase">
                    {answer}
                  </p>
                ) : null}
              </CardVerdict>
            }
          />
        </>
      )}
    </TranscriptCard>
  );
}
