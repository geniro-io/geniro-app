import {
  Check,
  ChevronDown,
  Eye,
  GraduationCap,
  TriangleAlert,
  X,
} from 'lucide-react';
import { useState } from 'react';

import { PRACTICE_STEP_IDS, type PracticeStepId } from '../../shared/contracts';
import { AttentionBar } from '../components/attention-bar';
import { ConfirmDialog } from '../components/confirm-dialog';
import { BottomSheet } from '../components/ui/bottom-sheet';
import { Button } from '../components/ui/button';
import { cn } from '../components/ui/utils';
import { PRACTICE_STEPS } from './practice-content';
import {
  currentStep,
  doneCount,
  minutesLeft,
  practiceSettled,
} from './practice-steps';
import type { RemovalPlan } from './sample-items';
import type { PracticeController, PracticeReward } from './use-practice';

const TOTAL = PRACTICE_STEP_IDS.length;
const RING_RADIUS = 12;
const RING_LENGTH = 2 * Math.PI * RING_RADIUS;
const BURST_DOTS = 12;
const BURST_HUES = ['bg-success', 'bg-violet', 'bg-info'] as const;

export interface PracticePanelProps {
  controller: PracticeController;
  onShowMe: (step: PracticeStepId) => void;
}

function progressLine(controller: PracticeController): string {
  const { practice } = controller;
  return practiceSettled(practice)
    ? 'All steps done'
    : `${doneCount(practice)} of ${TOTAL} done · about ${minutesLeft(practice)} min left`;
}

function PracticeRing({
  done,
  reward,
  size = 30,
}: {
  done: number;
  reward: PracticeReward | null;
  size?: number;
}): React.JSX.Element {
  const shown = RING_LENGTH * (1 - done / TOTAL);
  return (
    <span
      key={reward?.key ?? 0}
      data-slot="practice-ring"
      className={cn(
        'relative inline-flex shrink-0 items-center justify-center',
        reward !== null && 'practice-ring-bump',
      )}
      style={{ width: size, height: size }}
      role="img"
      aria-label={`${done} of ${TOTAL} steps done`}>
      <svg
        viewBox="0 0 30 30"
        className="size-full -rotate-90"
        aria-hidden="true">
        <circle
          cx="15"
          cy="15"
          r={RING_RADIUS}
          fill="none"
          strokeWidth="3"
          className="stroke-border"
        />
        <circle
          cx="15"
          cy="15"
          r={RING_RADIUS}
          fill="none"
          strokeWidth="3"
          strokeLinecap="round"
          strokeDasharray={RING_LENGTH}
          strokeDashoffset={shown}
          className="stroke-success"
        />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center text-[10.5px] font-semibold tabular-nums text-foreground">
        {done}
      </span>
    </span>
  );
}

function PracticeTitle({
  reward,
}: {
  reward: PracticeReward | null;
}): React.JSX.Element {
  return (
    <span className="relative w-fit text-[13px] font-semibold text-foreground">
      Practice
      {reward !== null ? (
        <span
          key={reward.key}
          aria-hidden="true"
          data-slot="practice-plus"
          className="practice-plus pointer-events-none absolute top-0 left-full ml-[6px] text-[13px] leading-[13px] font-bold text-success">
          +1
        </span>
      ) : null}
    </span>
  );
}

function RewardBurst(): React.JSX.Element {
  return (
    <span aria-hidden="true" className="pointer-events-none absolute inset-0">
      {Array.from({ length: BURST_DOTS }, (_, index) => {
        const angle = (index / BURST_DOTS) * 2 * Math.PI;
        return (
          <span
            key={index}
            className={cn(
              'practice-burst-dot absolute top-1/2 left-1/2 -mt-[3px] -ml-[3px] size-[6px] rounded-full',
              BURST_HUES[index % BURST_HUES.length],
            )}
            style={{
              ['--dx' as string]: `${Math.round(Math.cos(angle) * 22)}px`,
              ['--dy' as string]: `${Math.round(Math.sin(angle) * 22)}px`,
            }}
          />
        );
      })}
    </span>
  );
}

function StepCheck({
  state,
  celebrating,
}: {
  state: 'done' | 'skipped' | 'open';
  celebrating: boolean;
}): React.JSX.Element {
  return (
    <span className="relative flex size-[18px] shrink-0 items-center justify-center">
      <span
        data-slot="practice-step-check"
        data-state={state}
        className={cn(
          'flex size-[18px] items-center justify-center rounded-full',
          state === 'done' && 'bg-success text-success-foreground',
          state === 'skipped' &&
            'practice-skipped shadow-[inset_0_0_0_1.5px_var(--hint)]',
          state === 'open' && 'shadow-[inset_0_0_0_1.5px_var(--hint)]',
          celebrating && 'practice-check-pop',
        )}>
        {state === 'done' ? (
          <Check aria-hidden="true" className="size-[12px]" strokeWidth={3} />
        ) : null}
      </span>
      {celebrating ? <RewardBurst /> : null}
    </span>
  );
}

function StepList({
  controller,
  onShowMe,
}: PracticePanelProps): React.JSX.Element {
  const { practice, reward } = controller;
  const current = currentStep(practice);
  return (
    <ol className="flex flex-col gap-[2px]" aria-label="Practice steps">
      {PRACTICE_STEPS.map((step, index) => {
        const state = practice.steps[step.id] ?? 'open';
        const isCurrent = current === step.id;
        const celebrating = reward?.step === step.id;
        return (
          <li
            key={step.id}
            data-slot="practice-step"
            data-step={step.id}
            data-state={state}
            aria-current={isCurrent ? 'step' : undefined}
            className={cn(
              'rounded-xl',
              isCurrent &&
                'practice-next-fill relative my-[2px] px-[12px] pt-[12px] pb-[14px]',
            )}>
            {isCurrent ? (
              <>
                <AttentionBar tone="violet" inset="card" />
                <p className="ml-[30px] text-[11.5px] font-medium text-muted-foreground">
                  Next step · {index + 1} of {TOTAL}
                </p>
                <div className="mt-[4px] flex items-center gap-[8px] text-[15px] leading-[22px] font-semibold text-foreground">
                  <span
                    aria-hidden="true"
                    className="inline-flex size-[22px] shrink-0 items-center justify-center rounded-full bg-violet text-[12px] font-bold text-violet-foreground">
                    {index + 1}
                  </span>
                  {step.title}
                </div>
                <div className="ml-[30px]">
                  <p className="mt-[6px] text-[13px] leading-[19px] text-foreground">
                    {step.sentence}
                  </p>
                  <p className="mt-[10px] rounded-lg bg-card px-[9px] py-[6px] text-[12.5px] leading-[18px] text-foreground shadow-[0_0_0_1px_var(--violet-soft)]">
                    <span className="text-hint">Example · </span>
                    {step.example}
                  </p>
                  {step.warning === null ? null : (
                    <p
                      data-slot="practice-step-warning"
                      className="mt-[8px] flex items-start gap-[6px] text-[12.5px] leading-[18px] text-foreground">
                      <TriangleAlert
                        aria-hidden="true"
                        className="mt-[3px] size-[12px] shrink-0 text-attention"
                      />
                      <span>{step.warning}</span>
                    </p>
                  )}
                  <div className="mt-[12px] flex flex-wrap gap-[6px]">
                    <Button
                      title="Point at the control to use, step by step"
                      onClick={() => onShowMe(step.id)}>
                      <Eye aria-hidden="true" />
                      Show me
                    </Button>
                    <Button
                      variant="ghost"
                      title="Leave this step for later"
                      onClick={() => controller.skip(step.id)}>
                      Skip
                    </Button>
                  </div>
                </div>
              </>
            ) : (
              <>
                <div className="flex min-h-[36px] items-center gap-[10px] rounded-xl py-[6px] pr-[12px] pl-[14px] text-[13px] font-medium text-muted-foreground">
                  <StepCheck state={state} celebrating={celebrating} />
                  <span className="min-w-0 flex-1">
                    {index + 1}. {step.title}
                  </span>
                  {state === 'skipped' ? (
                    <Button
                      variant="ghost"
                      title={`Go back to ${step.title.toLowerCase()}`}
                      onClick={() => controller.undoSkip(step.id)}>
                      Do it
                    </Button>
                  ) : null}
                </div>
                {celebrating ? (
                  <p
                    key={reward?.key}
                    data-slot="practice-result"
                    className="practice-result-in flex items-start gap-[6px] pr-[12px] pb-[6px] pl-[42px] text-[12px] leading-[17px]">
                    <Check
                      aria-hidden="true"
                      className="mt-[2px] size-[12px] shrink-0 text-success"
                    />
                    <span className="text-foreground">{step.result}</span>
                  </p>
                ) : null}
              </>
            )}
          </li>
        );
      })}
    </ol>
  );
}

function RemovalDialog({
  plan,
  busy,
  error,
  onCancel,
  onConfirm,
}: {
  plan: RemovalPlan | null;
  busy: boolean;
  error: string | null;
  onCancel: () => void;
  onConfirm: () => void;
}): React.JSX.Element {
  const nothing =
    plan !== null &&
    plan.threads.length === 0 &&
    plan.project === null &&
    plan.overlays.length === 0 &&
    (plan.team === null || plan.team.keptForOtherProjects) &&
    plan.configs.length === 0 &&
    plan.groups.every((group) => group.keptForRealThreads) &&
    (plan.folder === null ||
      plan.folder.keptForRealThreads ||
      plan.folder.keptForRealProject);
  return (
    <ConfirmDialog
      open={plan !== null}
      busy={busy}
      error={error}
      title="Remove sample items?"
      confirmLabel="Remove"
      busyLabel="Removing…"
      confirmDisabled={nothing}
      onCancel={onCancel}
      onConfirm={onConfirm}>
      {plan === null ? null : nothing ? (
        <p>Nothing the practice made is left.</p>
      ) : (
        <>
          <p>Only what the practice made goes. Your own work stays.</p>
          <ul
            data-slot="practice-removal-list"
            className="mt-[8px] flex list-disc flex-col gap-[3px] pl-[18px] text-foreground">
            {plan.threads.map((thread) => (
              <li key={thread.id}>Sample thread “{thread.title}”</li>
            ))}
            {plan.groups.map((group) => (
              <li key={group.id}>
                Group “{group.name}”
                {group.keptForRealThreads ? (
                  <span className="text-muted-foreground">
                    {' '}
                    stays: it holds your own threads
                  </span>
                ) : null}
              </li>
            ))}
            {plan.project === null ? null : (
              <li>
                Sample project “{plan.project.name}”
                <span className="text-muted-foreground">
                  {' '}
                  with its board
                  {plan.project.cards === 0
                    ? null
                    : ` and ${plan.project.cards} ${plan.project.cards === 1 ? 'card' : 'cards'}`}
                </span>
              </li>
            )}
            {plan.overlays.map((overlay) => (
              <li key={overlay.slug}>
                Changes to “{overlay.teamName}” for the sample project
              </li>
            ))}
            {plan.team === null ? null : (
              <li>
                Sample team “{plan.team.name}”
                {plan.team.keptForOtherProjects ? (
                  <span className="text-muted-foreground">
                    {' '}
                    stays: one of your projects uses it
                  </span>
                ) : null}
              </li>
            )}
            {plan.configs.map((config) => (
              <li key={config.id}>Saved configuration “{config.name}”</li>
            ))}
            {plan.folder === null ? null : (
              <li>
                The sample folder
                {plan.folder.keptForRealThreads ? (
                  <span className="text-muted-foreground">
                    {' '}
                    stays: one of your threads runs in it
                  </span>
                ) : plan.folder.keptForRealProject ? (
                  <span className="text-muted-foreground">
                    {' '}
                    stays: one of your projects uses it
                  </span>
                ) : null}
              </li>
            )}
          </ul>
        </>
      )}
    </ConfirmDialog>
  );
}

/** Remove sample items: reads the exact list, asks, then removes it. */
export function useSampleRemoval(controller: PracticeController): {
  ask: () => void;
  dialog: React.JSX.Element;
} {
  const [plan, setPlan] = useState<RemovalPlan | null>(null);
  const ask = (): void => {
    void controller.planRemoval().then(setPlan);
  };
  return {
    ask,
    dialog: (
      <RemovalDialog
        plan={plan}
        busy={controller.busy === 'removing'}
        error={plan === null ? null : controller.error}
        onCancel={() => setPlan(null)}
        onConfirm={() => {
          if (plan !== null) {
            void controller.remove(plan).then((outcome) => {
              if (outcome.removed) {
                setPlan(null);
              } else if (outcome.plan !== null) {
                setPlan(outcome.plan);
              }
            });
          }
        }}
      />
    ),
  };
}

function PracticeEnd({
  controller,
}: {
  controller: PracticeController;
}): React.JSX.Element {
  const removal = useSampleRemoval(controller);
  const { practice } = controller;
  return (
    <section
      data-slot="practice-end"
      className="mb-[8px] rounded-xl border border-border bg-card px-[11px] py-[9px]">
      <p className="text-[13px] font-semibold text-foreground">
        You tried the basics
      </p>
      <p className="mt-[2px] text-[12.5px] leading-[18px] text-muted-foreground">
        Keep the sample items to play with, or remove them now or later from
        Settings → General. Only what the practice made is removed.
      </p>
      <ul
        className="mt-[8px] flex flex-wrap gap-[6px]"
        aria-label="What you tried">
        {PRACTICE_STEPS.map((step) => (
          <li
            key={step.id}
            className="inline-flex h-[22px] items-center gap-[4px] rounded-md bg-accent px-[7px] text-[11.5px] text-foreground">
            {practice.steps[step.id] === 'done' ? (
              <Check
                aria-hidden="true"
                className="size-[11px] text-success"
                strokeWidth={3}
              />
            ) : (
              <span aria-hidden="true" className="text-hint">
                –
              </span>
            )}
            {step.chip}
          </li>
        ))}
      </ul>
      <div className="mt-[10px] flex flex-wrap gap-[6px]">
        <Button onClick={removal.ask}>Remove sample items</Button>
        <Button variant="secondary" onClick={controller.keep}>
          Keep them
        </Button>
      </div>
      {removal.dialog}
    </section>
  );
}

function PanelHeader({
  controller,
  onClose,
}: {
  controller: PracticeController;
  onClose?: () => void;
}): React.JSX.Element {
  return (
    <div className="flex items-center gap-[10px] px-[14px] pt-[14px] pb-[10px]">
      <PracticeRing
        done={doneCount(controller.practice)}
        reward={controller.reward}
      />
      <span className="flex min-w-0 flex-1 flex-col">
        <PracticeTitle reward={controller.reward} />
        <span
          data-slot="practice-progress"
          className="text-[12px] leading-[16px] text-muted-foreground">
          {progressLine(controller)}
        </span>
      </span>
      {onClose ? (
        <Button
          variant="ghost"
          size="icon"
          aria-label="Close practice sheet"
          title="Close"
          onClick={onClose}>
          <ChevronDown aria-hidden="true" />
        </Button>
      ) : null}
      <Button
        variant="ghost"
        size="icon"
        aria-label="Hide practice"
        title="Hide practice. Bring it back from the title bar or Settings → General"
        onClick={() => controller.setHidden(true)}>
        <X aria-hidden="true" />
      </Button>
    </div>
  );
}

function PanelBody({
  controller,
  onShowMe,
  onClose,
}: PracticePanelProps & { onClose?: () => void }): React.JSX.Element {
  return (
    <>
      <PanelHeader controller={controller} onClose={onClose} />
      <div className="min-h-0 flex-1 overflow-y-auto px-[8px] pb-[14px]">
        {practiceSettled(controller.practice) ? (
          <PracticeEnd controller={controller} />
        ) : null}
        <StepList controller={controller} onShowMe={onShowMe} />
        {controller.error !== null && controller.busy === null ? (
          <p className="mt-[8px] px-[8px] text-[12px] text-destructive">
            {controller.error}
          </p>
        ) : null}
      </div>
    </>
  );
}

/** The desktop and tablet practice: a column of its own at the window's right. */
export function PracticeColumn(props: PracticePanelProps): React.JSX.Element {
  return (
    <aside
      aria-label="Practice"
      data-slot="practice-panel"
      className="relative flex w-[296px] shrink-0 flex-col border-l border-border bg-card max-sm:hidden">
      <PanelBody {...props} />
    </aside>
  );
}

/** The phone practice: a bar above the tab bar that opens into a sheet. */
export function PracticePhoneBar({
  controller,
  onShowMe,
  sheetOpen,
  onSheetOpenChange,
}: PracticePanelProps & {
  sheetOpen: boolean;
  onSheetOpenChange: (open: boolean) => void;
}): React.JSX.Element {
  const { practice, reward } = controller;
  const current = currentStep(practice);
  const rewarded = PRACTICE_STEPS.find((step) => step.id === reward?.step);
  const currentContent = PRACTICE_STEPS.find((step) => step.id === current);
  const stepNumber =
    currentContent === undefined
      ? 0
      : PRACTICE_STEPS.indexOf(currentContent) + 1;
  return (
    <div
      data-slot="practice-phone-bar"
      className="shrink-0 bg-sidebar px-[8px] py-[6px] sm:hidden">
      <div className="practice-next-fill relative flex h-[52px] items-center gap-[10px] rounded-xl pr-[8px] pl-[14px] shadow-[0_0_0_1px_var(--violet-soft)]">
        <AttentionBar tone="violet" inset="card" />
        <button
          type="button"
          aria-label="Open practice"
          className="focus-outline flex h-full min-w-0 flex-1 items-center gap-[10px] rounded-xl text-left"
          onClick={() => onSheetOpenChange(true)}>
          <PracticeRing done={doneCount(practice)} reward={reward} size={28} />
          <span className="flex min-w-0 flex-1 flex-col">
            <span
              key={reward?.key ?? 'eyebrow'}
              data-slot="practice-phone-eyebrow"
              className={cn(
                'flex min-w-0 items-center text-[11.5px] leading-[15px] font-medium',
                rewarded
                  ? 'practice-result-in text-success'
                  : 'text-muted-foreground',
              )}>
              {rewarded ? (
                <>
                  <Check
                    aria-hidden="true"
                    className="mr-[4px] size-[12px] shrink-0"
                    strokeWidth={3}
                  />
                  <span className="min-w-0 truncate">
                    {rewarded.doneWord} · {doneCount(practice)} of {TOTAL} done
                  </span>
                  <span
                    aria-hidden="true"
                    data-slot="practice-plus"
                    className="practice-plus relative ml-[2px] font-bold">
                    +1
                  </span>
                </>
              ) : (
                <span className="min-w-0 truncate">
                  {currentContent === undefined ? (
                    'Practice'
                  ) : (
                    <>
                      Practice · {stepNumber} of {TOTAL}
                    </>
                  )}
                </span>
              )}
            </span>
            <span
              data-slot="practice-phone-line"
              className="truncate text-[13.5px] leading-[19px] font-semibold text-foreground">
              {practiceSettled(practice)
                ? 'All steps done · tap to finish'
                : (currentContent?.title ?? '')}
            </span>
          </span>
        </button>
        {currentContent === undefined ? null : (
          <Button
            className="h-touch px-[12px]"
            title="Point at the control to use, step by step"
            onClick={() => onShowMe(currentContent.id)}>
            <Eye aria-hidden="true" />
            Show me
          </Button>
        )}
      </div>
      <BottomSheet open={sheetOpen} onClose={() => onSheetOpenChange(false)}>
        <div data-slot="practice-sheet" className="flex max-h-[70dvh] flex-col">
          <PanelBody
            controller={controller}
            onShowMe={onShowMe}
            onClose={() => onSheetOpenChange(false)}
          />
        </div>
      </BottomSheet>
    </div>
  );
}

/** The title bar's way back to a hidden practice. */
export function PracticeTitleChip({
  controller,
}: {
  controller: PracticeController;
}): React.JSX.Element {
  return (
    <button
      type="button"
      data-slot="practice-title-chip"
      title="Show the practice"
      className="app-no-drag inline-flex h-[24px] items-center gap-[5px] rounded-md px-[8px] text-[12px] text-muted-foreground transition-colors duration-fast ease-standard hover:bg-accent hover:text-foreground focus-outline"
      onClick={() => controller.setHidden(false)}>
      <GraduationCap aria-hidden="true" className="size-[13px]" />
      Practice {doneCount(controller.practice)}/{TOTAL}
    </button>
  );
}
