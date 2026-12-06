import {
  Check,
  ChevronDown,
  Eye,
  GraduationCap,
  TriangleAlert,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import { PRACTICE_STEP_IDS, type PracticeStepId } from '../../shared/contracts';
import { AttentionBar } from '../components/attention-bar';
import { BottomSheet } from '../components/ui/bottom-sheet';
import { Button } from '../components/ui/button';
import { Row } from '../components/ui/row';
import { cn } from '../components/ui/utils';
import { PRACTICE_STEPS, PROJECT_NEEDS_MODEL } from './practice-content';
import {
  currentStep,
  doneCount,
  practiceProgressLine,
  practiceSettled,
} from './practice-steps';
import { useSampleRemoval } from './removal-dialog';
import type { PracticeController, PracticeReward } from './use-practice';

const TOTAL = PRACTICE_STEP_IDS.length;
const RING_RADIUS = 12;
const RING_LENGTH = 2 * Math.PI * RING_RADIUS;
const BURST_DOTS = 12;
const BURST_HUES = ['bg-success', 'bg-violet', 'bg-info'] as const;
const CONFETTI_PIECES = 26;
const CONFETTI_HUES = [
  'bg-success',
  'bg-violet',
  'bg-info',
  'bg-attention',
] as const;
/** The confetti's longest piece: its fall plus its latest start. */
export const PRACTICE_CONFETTI_MS = 1900;

export interface PracticePanelProps {
  controller: PracticeController;
  onShowMe: (step: PracticeStepId) => void;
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

const STEP_STATE_WORD = {
  done: 'Done',
  skipped: 'Skipped',
  open: 'Not done yet',
} as const;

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
        role="img"
        aria-label={STEP_STATE_WORD[state]}
        title={STEP_STATE_WORD[state]}
        className={cn(
          'flex size-[18px] items-center justify-center rounded-full',
          state === 'done' && 'bg-success text-success-foreground',
          state === 'skipped' && 'border-[1.5px] border-dashed border-hint',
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

function StepRow({
  controller,
  index,
}: {
  controller: PracticeController;
  index: number;
}): React.JSX.Element | null {
  const step = PRACTICE_STEPS[index];
  if (step === undefined) {
    return null;
  }
  const { practice, reward } = controller;
  const state = practice.steps[step.id] ?? 'open';
  const celebrating = reward?.step === step.id;
  const label = `${index + 1}. ${step.rowTitle}`;
  return (
    <Row
      gap={2.5}
      className={cn(
        'h-[40px] rounded-xl pr-[12px] pl-[14px] text-[13px] font-medium',
        state === 'open' ? 'text-foreground' : 'text-muted-foreground',
      )}>
      <StepCheck state={state} celebrating={celebrating} />
      <span className="relative flex h-[20px] min-w-0 flex-1 items-center">
        <span
          data-slot="practice-step-title"
          title={step.title === step.rowTitle ? undefined : step.title}
          className={cn(
            'min-w-0 truncate transition-opacity duration-base ease-standard',
            celebrating && 'opacity-0',
          )}>
          {label}
        </span>
        {celebrating ? (
          <span
            key={reward?.key}
            data-slot="practice-result"
            title={step.result}
            className="practice-result-in absolute inset-0 flex min-w-0 items-center gap-[5px] text-foreground">
            <Check
              aria-hidden="true"
              className="size-[12px] shrink-0 text-success"
              strokeWidth={3}
            />
            <span className="min-w-0 truncate">{step.resultLine}</span>
          </span>
        ) : null}
      </span>
      {state === 'skipped' ? (
        <Button
          variant="ghost"
          className="shrink-0"
          title={`Go back to ${step.title.toLowerCase()}`}
          onClick={() => controller.undoSkip(step.id)}>
          Do it
        </Button>
      ) : null}
    </Row>
  );
}

function NextStepCard({
  controller,
  index,
  onShowMe,
}: PracticePanelProps & { index: number }): React.JSX.Element | null {
  const step = PRACTICE_STEPS[index];
  if (step === undefined) {
    return null;
  }
  const needsModel = step.id === 'project' && controller.sampleProject !== null;
  return (
    <>
      <AttentionBar tone="violet" inset="card" />
      <p className="text-[11.5px] font-medium text-muted-foreground">
        Next step
      </p>
      <div className="mt-[4px] flex items-center gap-[8px] text-[15px] leading-[22px] font-semibold text-foreground">
        <span
          aria-hidden="true"
          className="inline-flex size-[22px] shrink-0 items-center justify-center rounded-full bg-violet text-[12px] font-bold text-violet-foreground">
          {index + 1}
        </span>
        {step.title}
      </div>
      <p
        data-slot="practice-step-sentence"
        className="mt-[6px] text-[13px] leading-[19px] text-foreground">
        {needsModel ? PROJECT_NEEDS_MODEL : step.sentence}
      </p>
      {needsModel ? null : (
        <p className="mt-[10px] rounded-lg bg-card px-[9px] py-[6px] text-[12.5px] leading-[18px] text-foreground shadow-[0_0_0_1px_var(--violet-soft)]">
          <span className="text-hint">Example · </span>
          {step.example}
        </p>
      )}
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
    </>
  );
}

function StepList({
  controller,
  onShowMe,
}: PracticePanelProps): React.JSX.Element {
  const { practice } = controller;
  const current = currentStep(practice);
  return (
    <ol className="flex flex-col gap-[2px]" aria-label="Practice steps">
      {PRACTICE_STEPS.map((step, index) => {
        const isCurrent = current === step.id;
        return (
          <li
            key={step.id}
            data-slot="practice-step"
            data-step={step.id}
            data-state={practice.steps[step.id] ?? 'open'}
            aria-current={isCurrent ? 'step' : undefined}
            className={cn(
              'rounded-xl',
              isCurrent &&
                'practice-next-fill relative my-[2px] px-[12px] pt-[12px] pb-[14px]',
            )}>
            {isCurrent ? (
              <NextStepCard
                controller={controller}
                index={index}
                onShowMe={onShowMe}
              />
            ) : (
              <StepRow controller={controller} index={index} />
            )}
          </li>
        );
      })}
    </ol>
  );
}

function PracticeConfetti(): React.JSX.Element {
  return (
    <span
      aria-hidden="true"
      data-slot="practice-confetti"
      className="pointer-events-none absolute inset-0 z-10 overflow-hidden">
      {Array.from({ length: CONFETTI_PIECES }, (_, index) => (
        <span
          key={index}
          className={cn(
            'practice-confetti-piece absolute -top-[8px] h-[9px] w-[6px] rounded-sm',
            CONFETTI_HUES[index % CONFETTI_HUES.length],
          )}
          style={{
            left: `${4 + ((index * 37) % 92)}%`,
            animationDelay: `${(index % 7) * 40}ms`,
            ['--dx' as string]: `${((index * 53) % 60) - 30}px`,
            ['--dy' as string]: `${160 + ((index * 29) % 140)}px`,
            ['--r' as string]: `${((index * 71) % 540) - 270}deg`,
          }}
        />
      ))}
    </span>
  );
}

/** Plays the finale's confetti once, when the last step settles while the panel is open. */
function useFinaleCelebration(settled: boolean): boolean {
  const [celebrating, setCelebrating] = useState(false);
  const before = useRef(settled);
  useEffect(() => {
    const was = before.current;
    before.current = settled;
    if (!settled || was) {
      return;
    }
    setCelebrating(true);
    const timer = window.setTimeout(
      () => setCelebrating(false),
      PRACTICE_CONFETTI_MS,
    );
    return () => window.clearTimeout(timer);
  }, [settled]);
  return celebrating && settled;
}

function PracticeEnd({
  controller,
  celebrating,
}: {
  controller: PracticeController;
  celebrating: boolean;
}): React.JSX.Element {
  const removal = useSampleRemoval(controller);
  const { practice } = controller;
  const done = doneCount(practice);
  return (
    <section
      data-slot="practice-end"
      className="practice-next-fill relative mb-[8px] rounded-xl px-[12px] pt-[12px] pb-[14px]">
      <AttentionBar tone="violet" inset="card" />
      <Row gap={2.5}>
        <span
          data-slot="practice-badge"
          className={cn(
            'flex size-[40px] shrink-0 items-center justify-center rounded-full bg-violet text-violet-foreground',
            celebrating && 'practice-check-pop',
          )}>
          <GraduationCap aria-hidden="true" className="size-[18px]" />
        </span>
        <span className="flex min-w-0 flex-col">
          <span className="text-[14px] leading-[19px] font-semibold text-foreground">
            Geniro basics
          </span>
          <span
            data-slot="practice-end-count"
            className="text-[12px] leading-[17px] text-muted-foreground">
            {done === TOTAL
              ? `All ${TOTAL} steps done. You’re ready.`
              : `${done} of ${TOTAL} done. Skipped steps wait for you.`}
          </span>
        </span>
      </Row>
      <p className="mt-[8px] text-[12.5px] leading-[18px] text-muted-foreground">
        Keep the sample items to play with, or remove them. You can also do it
        later in Settings → General.
      </p>
      <div className="mt-[10px] flex flex-wrap gap-[6px]">
        <Button variant="secondary" onClick={removal.ask}>
          Remove sample items…
        </Button>
        <Button variant="ghost" onClick={controller.keep}>
          Keep them
        </Button>
      </div>
      {removal.error === null ? null : (
        <p
          role="alert"
          data-slot="practice-end-error"
          className="mt-[8px] text-[12px] leading-[17px] text-destructive">
          {removal.error}
        </p>
      )}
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
          {practiceProgressLine(controller.practice)}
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
  const settled = practiceSettled(controller.practice);
  const celebrating = useFinaleCelebration(settled);
  return (
    <>
      {celebrating ? <PracticeConfetti /> : null}
      <PanelHeader controller={controller} onClose={onClose} />
      <div className="min-h-0 flex-1 overflow-y-auto px-[8px] pb-[14px]">
        {settled ? (
          <PracticeEnd controller={controller} celebrating={celebrating} />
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
      className="relative flex w-[296px] shrink-0 flex-col overflow-hidden border-l border-border bg-card max-sm:hidden">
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
        <div
          data-slot="practice-sheet"
          className="relative flex max-h-[70dvh] flex-col overflow-hidden">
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
