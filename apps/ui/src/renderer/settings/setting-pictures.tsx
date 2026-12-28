import {
  ArrowRight,
  Check,
  ChevronRight,
  FileText,
  Lightbulb,
  MessagesSquare,
  NotebookPen,
  Pencil,
  Play,
  ScanSearch,
  Search,
} from 'lucide-react';
import type React from 'react';
import { Fragment } from 'react';

import type { MemorySettings, Settings } from '../../shared/contracts';
import { primaryKeys } from '../../shared/shortcuts';
import { Kbd } from '../components/ui/kbd';
import { cn } from '../components/ui/utils';
import { useTouchDevice } from '../components/use-touch-device';

/*
 * Drawings under some settings, for the eye only: the row's own words say what
 * each setting does. Their loops move in `steps()`, and the frame a loop rests
 * on when motion is reduced is the one that reads on its own.
 */

function Picture({
  children,
}: {
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <div
      aria-hidden="true"
      data-slot="setting-picture"
      className="px-[14px] py-[14px]">
      <div className="mx-auto flex w-full max-w-[380px] flex-col gap-[8px] rounded-card border border-border bg-background p-[12px] text-[12px] leading-[1.45] text-foreground max-sm:text-[13px]">
        {children}
      </div>
    </div>
  );
}

const STEPS = [
  { icon: Search, words: 'Read auth.ts' },
  { icon: Pencil, words: 'Edit auth.ts' },
  { icon: Play, words: 'Run tests' },
] as const;

/** One turn of a chat, with its steps open and then folded behind one line. */
export function FoldStepsPicture(): React.JSX.Element {
  const answer = <span>Fixed. All tests pass.</span>;
  return (
    <Picture>
      <span className="self-end rounded-lg bg-accent px-[10px] py-[5px]">
        Fix the login bug
      </span>
      <div className="grid">
        <div className="col-start-1 row-start-1 flex flex-col gap-[8px] opacity-0 animate-[settings-steps-open_6s_steps(3)_infinite] motion-reduce:animate-none">
          <span className="flex flex-col gap-[3px] text-muted-foreground">
            {STEPS.map((step) => (
              <span key={step.words} className="flex items-center gap-[6px]">
                <step.icon className="size-[12px] shrink-0" />
                {step.words}
              </span>
            ))}
          </span>
          {answer}
        </div>
        <div className="col-start-1 row-start-1 flex flex-col gap-[8px] self-start animate-[settings-steps-folded_6s_steps(3)_infinite] motion-reduce:animate-none">
          <span className="flex items-center gap-[6px] text-muted-foreground">
            <ChevronRight className="size-[12px] shrink-0" />3 steps
          </span>
          {answer}
        </div>
      </div>
    </Picture>
  );
}

const GHOST_CLASS =
  'animate-[settings-ghost_5s_steps(8)_infinite] motion-reduce:animate-none';

/** The grey reply waiting in the message field, and the press that takes it. */
export function SuggestedReplyPicture(): React.JSX.Element {
  const touch = useTouchDevice();
  return (
    <Picture>
      <span>Tests pass. Should I open a pull request?</span>
      <span className="flex min-h-[40px] items-center justify-between gap-[8px] rounded-control border border-border bg-card px-[10px]">
        <span className={cn('text-muted-foreground', GHOST_CLASS)}>
          Yes, open a draft
        </span>
        {touch ? (
          <span
            className={cn(
              'rounded-[8px] bg-accent px-[12px] py-[4px] text-[13px] font-medium',
              GHOST_CLASS,
            )}>
            Use
          </span>
        ) : (
          <Kbd variant="tone" className={GHOST_CLASS}>
            {primaryKeys('accept-suggestion')}
          </Kbd>
        )}
      </span>
    </Picture>
  );
}

const DOT_CLASS =
  'relative size-[12px] rounded-full bg-primary animate-[settings-dot_5s_steps(10)_infinite_both] motion-reduce:animate-none';

const DOT_DELAYS = [
  '',
  '[animation-delay:0.4s]',
  '[animation-delay:0.8s]',
  '[animation-delay:1.2s]',
  '[animation-delay:1.6s]',
  '[animation-delay:2s]',
] as const;

function Channel({
  name,
  children,
}: {
  name: string;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <span className="grid grid-cols-[52px_1fr] items-center gap-[8px]">
      <span className="font-semibold">{name}</span>
      <span className="relative flex h-[20px] items-center justify-between before:absolute before:inset-x-0 before:top-[9px] before:h-[2px] before:bg-border">
        {children}
      </span>
    </span>
  );
}

/** What each channel gets: Beta every change, Stable only a release. */
export function UpdateChannelPicture(): React.JSX.Element {
  return (
    <Picture>
      <Channel name="Beta">
        {DOT_DELAYS.map((delay) => (
          <span key={delay} className={cn(DOT_CLASS, delay)} />
        ))}
      </Channel>
      <Channel name="Stable">
        {DOT_DELAYS.slice(1).map((delay) => (
          <span
            key={delay}
            className="relative size-[12px] rounded-full border-2 border-muted-foreground/50 bg-background"
          />
        ))}
        <span className={cn(DOT_CLASS, 'size-[18px] [animation-delay:2.4s]')} />
      </Channel>
      <span className="text-center text-muted-foreground">
        each dot is one change
      </span>
    </Picture>
  );
}

const APPEAR_CLASS =
  'animate-[settings-ghost_6s_steps(6)_infinite_both] motion-reduce:animate-none';

const APPEAR_DELAYS = [
  '',
  '[animation-delay:0.7s]',
  '[animation-delay:1.4s]',
] as const;

const TOOL_CALLS = [
  { icon: Search, words: 'Find a chat' },
  { icon: FileText, words: 'Read a task' },
  { icon: NotebookPen, words: 'Save a note' },
] as const;

function ToolCall({
  call,
}: {
  call: (typeof TOOL_CALLS)[number];
}): React.JSX.Element {
  return (
    <span className="flex items-center gap-[6px]">
      <call.icon className="size-[12px] shrink-0 text-muted-foreground" />
      {call.words}
    </span>
  );
}

function ToolsWay({
  name,
  count,
  chosen,
  children,
}: {
  name: string;
  count: string;
  chosen: boolean;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <span
      data-chosen={chosen}
      className={cn(
        'flex min-w-0 flex-col gap-[6px] rounded-control border-2 p-[6px]',
        chosen ? 'border-primary' : 'border-transparent',
      )}>
      <span className="font-semibold">{name}</span>
      {children}
      <span className="mt-auto text-muted-foreground">{count}</span>
    </span>
  );
}

/** Three of Geniro's tools: one script's step, or a step each. */
export function ToolsModePicture({
  mode,
}: {
  mode: Settings['geniroTools'];
}): React.JSX.Element {
  return (
    <Picture>
      <span className="grid grid-cols-2 gap-[8px]">
        <ToolsWay name="With scripts" count="1 step" chosen={mode === 'code'}>
          <span
            className={cn(
              'flex flex-col gap-[4px] rounded-control bg-accent px-[8px] py-[6px]',
              APPEAR_CLASS,
            )}>
            {TOOL_CALLS.map((call) => (
              <ToolCall key={call.words} call={call} />
            ))}
          </span>
        </ToolsWay>
        <ToolsWay name="One by one" count="3 steps" chosen={mode === 'classic'}>
          {TOOL_CALLS.map((call, index) => (
            <span
              key={call.words}
              className={cn(
                'rounded-control bg-accent px-[8px] py-[4px]',
                APPEAR_CLASS,
                APPEAR_DELAYS[index],
              )}>
              <ToolCall call={call} />
            </span>
          ))}
        </ToolsWay>
      </span>
    </Picture>
  );
}

/** An agent after your message: kept ready for a while, then closed. */
export function IdleAgentPicture({
  minutes,
}: {
  minutes: number;
}): React.JSX.Element {
  return (
    <Picture>
      <span className="font-semibold">Your message</span>
      <span className="grid grid-cols-[3fr_2fr] items-center gap-[4px]">
        <span className="h-[6px] rounded-full bg-accent">
          <span className="block h-full origin-left rounded-full bg-primary animate-[settings-fill_6s_steps(12)_infinite] motion-reduce:animate-none" />
        </span>
        <span className="border-t-2 border-dashed border-border" />
      </span>
      <span className="grid grid-cols-[3fr_2fr] gap-[4px] text-muted-foreground">
        <span>ready for {minutes} min</span>
        <span>then closed</span>
      </span>
      <span className="grid grid-cols-[3fr_2fr] gap-[4px]">
        <span className="rounded-control bg-accent px-[8px] py-[4px]">
          Next reply: at once
        </span>
        <span className="rounded-control border border-border px-[8px] py-[4px]">
          Starts again
        </span>
      </span>
    </Picture>
  );
}

const WAVE = [
  'h-[6px]',
  'h-[12px]',
  'h-[16px]',
  'h-[8px]',
  'h-[14px]',
  'h-[10px]',
] as const;

const WAVE_DELAYS = [
  '',
  '[animation-delay:0.25s]',
  '[animation-delay:0.5s]',
  '[animation-delay:0.75s]',
  '[animation-delay:1s]',
  '[animation-delay:1.25s]',
] as const;

function Wave({
  barClass = 'bg-muted-foreground',
}: {
  barClass?: string;
}): React.JSX.Element {
  return (
    <span className="flex h-[18px] flex-1 items-center justify-center gap-[3px]">
      {WAVE.map((height, index) => (
        <span
          key={WAVE_DELAYS[index]}
          className={cn(
            'w-[3px] rounded-full animate-[settings-dot_5s_steps(10)_infinite_both] motion-reduce:animate-none',
            barClass,
            height,
            WAVE_DELAYS[index],
          )}
        />
      ))}
    </span>
  );
}

const PRESS_CLASS =
  'animate-[settings-press_5s_steps(1)_infinite] motion-reduce:animate-none';

/** The two ways the one shortcut listens. */
export function VoiceShortcutPicture(): React.JSX.Element {
  const keys = primaryKeys('dictate');
  return (
    <Picture>
      <span className="font-semibold">Press, talk, press again</span>
      <span className="flex items-center gap-[8px]">
        <Kbd variant="tone" className={PRESS_CLASS}>
          {keys}
        </Kbd>
        <Wave />
        <Kbd
          variant="tone"
          className={cn(PRESS_CLASS, '[animation-delay:2.5s]')}>
          {keys}
        </Kbd>
      </span>
      <span className="font-semibold">Or hold while you talk</span>
      <span className="flex min-h-[28px] items-center gap-[8px] rounded-control bg-primary px-[10px] text-primary-foreground">
        <span className="font-medium">{keys}</span>
        <Wave barClass="bg-primary-foreground" />
      </span>
    </Picture>
  );
}

function Line({
  name,
  children,
}: {
  name: string;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <span className="grid grid-cols-[84px_1fr] items-center gap-[8px]">
      <span className="text-muted-foreground">{name}</span>
      <span className="flex min-w-0">{children}</span>
    </span>
  );
}

const NOTE_CLASS =
  'flex items-center gap-[6px] rounded-control bg-accent px-[8px] py-[4px]';

/** A note one chat saves and a later one finds, past your review when asked. */
export function MemoryPicture({
  writes,
}: {
  writes: MemorySettings['agentWrites'];
}): React.JSX.Element {
  return (
    <Picture>
      <Line name="One chat">
        <span className={cn(NOTE_CLASS, APPEAR_CLASS)}>
          <NotebookPen className="size-[12px] shrink-0 text-muted-foreground" />
          Tests run with pnpm
        </span>
      </Line>
      {writes === 'pending' ? (
        <Line name="You">
          <span className={cn(NOTE_CLASS, APPEAR_CLASS, APPEAR_DELAYS[1])}>
            <Check className="size-[12px] shrink-0 text-muted-foreground" />
            Approve it
          </span>
        </Line>
      ) : null}
      <Line name="A later chat">
        <span className={cn(APPEAR_CLASS, APPEAR_DELAYS[2])}>
          Runs the tests with pnpm
        </span>
      </Line>
    </Picture>
  );
}

/** One search, by words and by meaning. */
export function MeaningSearchPicture(): React.JSX.Element {
  return (
    <Picture>
      <span className="flex min-h-[32px] items-center gap-[6px] rounded-control border border-border bg-card px-[10px]">
        <Search className="size-[12px] shrink-0 text-muted-foreground" />
        sign-in broken
      </span>
      <Line name="By words">
        <span className="text-muted-foreground">Nothing found</span>
      </Line>
      <Line name="By meaning">
        <span className={cn(NOTE_CLASS, APPEAR_CLASS, APPEAR_DELAYS[1])}>
          Login fails on Safari
        </span>
      </Line>
    </Picture>
  );
}

const ANALYSIS_STAGES = [
  { icon: MessagesSquare, words: 'Your chats' },
  { icon: ScanSearch, words: 'A model reads them' },
  { icon: Lightbulb, words: 'Ideas to fix' },
] as const;

/** What an analysis takes in and gives back. */
export function AnalysisPicture(): React.JSX.Element {
  return (
    <Picture>
      <span className="flex items-start gap-[4px] text-center">
        {ANALYSIS_STAGES.map((stage, index) => (
          <Fragment key={stage.words}>
            {index === 0 ? null : (
              <ArrowRight className="mt-[9px] size-[14px] shrink-0 text-muted-foreground" />
            )}
            <span
              className={cn(
                'flex min-w-0 flex-1 flex-col items-center gap-[4px]',
                APPEAR_CLASS,
                APPEAR_DELAYS[index],
              )}>
              <span className="flex size-[32px] items-center justify-center rounded-control bg-accent">
                <stage.icon className="size-[16px]" />
              </span>
              {stage.words}
            </span>
          </Fragment>
        ))}
      </span>
    </Picture>
  );
}
