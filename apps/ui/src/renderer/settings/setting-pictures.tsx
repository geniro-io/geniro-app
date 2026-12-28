import { ChevronRight, Pencil, Play, Search } from 'lucide-react';
import type React from 'react';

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
      <div className="mx-auto flex w-full max-w-[380px] flex-col gap-[8px] rounded-card border border-border bg-background p-[12px] text-[12px] leading-[1.45] text-foreground">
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
