import {
  Brain,
  ChevronRight,
  FileText,
  Lightbulb,
  type LucideIcon,
  MessageSquare,
  MessagesSquare,
  NotebookPen,
  ScanSearch,
  Search,
  UserRound,
} from 'lucide-react';
import type React from 'react';
import { Fragment } from 'react';

import type {
  MemorySettings,
  Settings,
  UpdateChannel,
} from '../../shared/contracts';
import { cn } from '../components/ui/utils';

/*
 * The drawings of some settings, for the eye only: the words beside them say
 * what each does. A choice's picture moves by its card's `--pick-run`, in
 * `steps()`, and stands complete when motion is reduced.
 */

const TRAVEL =
  'animate-[settings-pick-go_2.4s_steps(14)_var(--pick-run)] motion-reduce:animate-none';
const TRAVEL_NEXT =
  'animate-[settings-pick-go-next_2.4s_steps(14)_var(--pick-run)] motion-reduce:animate-none';

/** A picture's parts, one after another. */
const APPEAR = [
  'animate-[settings-pick-in_2.4s_steps(4)_var(--pick-run)] motion-reduce:animate-none',
  'animate-[settings-pick-in_2.4s_steps(4)_.3s_var(--pick-run)_backwards] motion-reduce:animate-none',
  'animate-[settings-pick-in_2.4s_steps(4)_.6s_var(--pick-run)_backwards] motion-reduce:animate-none',
  'animate-[settings-pick-in_2.4s_steps(4)_.9s_var(--pick-run)_backwards] motion-reduce:animate-none',
] as const;

const ICON_CLASS = 'size-[14px] shrink-0 max-sm:size-[16px]';

function Tile({
  icon,
  className,
}: {
  icon: LucideIcon;
  className?: string;
}): React.JSX.Element {
  const Icon = icon;
  return (
    <span
      className={cn(
        'flex size-[24px] shrink-0 items-center justify-center rounded-[6px] bg-secondary text-foreground max-sm:size-[28px]',
        className,
      )}>
      <Icon className={ICON_CLASS} />
    </span>
  );
}

/** The path from one tile to the next, with the dot that travels it. */
function Link({
  travel,
  className,
}: {
  travel?: string;
  className?: string;
}): React.JSX.Element {
  return (
    <span className={cn('relative h-[2px] flex-1 bg-border-strong', className)}>
      {travel === undefined ? null : (
        <span
          className={cn(
            'absolute top-[-2px] left-0 size-[6px] rounded-full bg-primary opacity-0',
            travel,
          )}
        />
      )}
    </span>
  );
}

/** A note from a chat to memory, past the user's review when asked. */
export const AGENT_WRITES_PICTURES: Record<
  MemorySettings['agentWrites'],
  React.ReactNode
> = {
  active: (
    <>
      <Tile icon={MessageSquare} />
      <Link travel={TRAVEL} />
      <Tile icon={Brain} />
    </>
  ),
  pending: (
    <>
      <Tile icon={MessageSquare} />
      <Link travel={TRAVEL} />
      <Tile icon={UserRound} />
      <Link travel={TRAVEL_NEXT} />
      <Tile icon={Brain} />
    </>
  ),
};

/** Three of Geniro's tools: in one script, or a step each. */
export const TOOLS_MODE_PICTURES: Record<
  Settings['geniroTools'],
  React.ReactNode
> = {
  code: (
    <span
      className={cn(
        'flex h-full w-full items-center justify-evenly rounded-[6px] bg-secondary text-foreground',
        APPEAR[0],
      )}>
      <Search className={ICON_CLASS} />
      <FileText className={ICON_CLASS} />
      <NotebookPen className={ICON_CLASS} />
    </span>
  ),
  classic: (
    <>
      <Tile icon={Search} className={APPEAR[0]} />
      <Link />
      <Tile icon={FileText} className={APPEAR[1]} />
      <Link />
      <Tile icon={NotebookPen} className={APPEAR[2]} />
    </>
  ),
};

const BARS_CLASS =
  'flex h-full w-full flex-col justify-center gap-[4px] max-sm:gap-[5px]';
const BAR_CLASS = 'block h-[3px] shrink-0 rounded-[2px] bg-border-strong';
const ANSWER_CLASS = cn(BAR_CLASS, 'w-full bg-foreground');

/** One answer with its steps above it, and with them behind one line. */
export const FOLD_STEPS_PICTURES: Record<'shown' | 'folded', React.ReactNode> =
  {
    shown: (
      <span className={BARS_CLASS}>
        <span className={cn(BAR_CLASS, 'w-[72%]', APPEAR[0])} />
        <span className={cn(BAR_CLASS, 'w-[52%]', APPEAR[1])} />
        <span className={cn(BAR_CLASS, 'w-[62%]', APPEAR[2])} />
        <span className={cn(ANSWER_CLASS, APPEAR[3])} />
      </span>
    ),
    folded: (
      <span className={BARS_CLASS}>
        <span
          className={cn(
            '-ml-[3px] flex h-[12px] items-center gap-[3px] text-muted-foreground',
            APPEAR[0],
          )}>
          <ChevronRight className="size-[12px] shrink-0" />
          <span className={cn(BAR_CLASS, 'flex-1')} />
        </span>
        <span className={cn(ANSWER_CLASS, APPEAR[1])} />
      </span>
    ),
  };

const CHANNEL_CLASS =
  'relative flex w-full items-center justify-between before:absolute before:inset-x-[3px] before:top-1/2 before:-mt-px before:h-[2px] before:bg-border-strong';
const DOT_CLASS = 'relative size-[7px] rounded-full bg-foreground';

/** What each channel gets: Stable only a release, Beta every change. */
export const UPDATE_CHANNEL_PICTURES: Record<UpdateChannel, React.ReactNode> = {
  stable: (
    <span className={CHANNEL_CLASS}>
      {[0, 1, 2, 3].map((change) => (
        <span
          key={change}
          className="relative size-[7px] rounded-full border-2 border-border-strong bg-background"
        />
      ))}
      <span className={cn(DOT_CLASS, 'size-[14px]', APPEAR[0])} />
    </span>
  ),
  beta: (
    <span className={CHANNEL_CLASS}>
      {[0, 0, 1, 1, 2, 2].map((step, change) => (
        <span key={change} className={cn(DOT_CLASS, APPEAR[step])} />
      ))}
    </span>
  ),
};

function SearchWay({
  name,
  children,
}: {
  name: string;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <span className="grid grid-cols-[76px_1fr] items-center gap-[8px]">
      <span className="text-muted-foreground">{name}</span>
      {children}
    </span>
  );
}

/** One search, by words and by meaning. */
export function MeaningSearchPicture(): React.JSX.Element {
  return (
    <div
      aria-hidden="true"
      data-slot="setting-picture"
      className="flex flex-col gap-[8px] rounded-control bg-background p-[10px] text-[12px] leading-[1.45] text-foreground">
      <span className="flex h-[28px] items-center gap-[6px] rounded-control border border-border bg-card px-[8px]">
        <Search className="size-[12px] shrink-0" />
        sign-in broken
      </span>
      <SearchWay name="By words">
        <span className="text-muted-foreground">Nothing found</span>
      </SearchWay>
      <SearchWay name="By meaning">
        <span className="w-max rounded-[6px] bg-secondary px-[8px] py-[3px]">
          Login fails on Safari
        </span>
      </SearchWay>
    </div>
  );
}

const ANALYSIS_STAGES = [
  { icon: MessagesSquare, words: 'Your chats', narrow: 'start' },
  { icon: ScanSearch, words: 'A model reads them', narrow: 'center' },
  { icon: Lightbulb, words: 'Ideas to fix', narrow: 'end' },
] as const;

const NARROW_STAGE = {
  start: '@max-[520px]:items-start',
  center: '',
  end: '@max-[520px]:items-end',
} as const;

/*
 * Under 520px the words go under their tiles, and each path is drawn between
 * two tiles, 8px short of either.
 */
const NARROW_LINK =
  '@max-[520px]:absolute @max-[520px]:top-[11px] @max-[520px]:w-[calc(50%-52px)] @max-[520px]:max-sm:top-[13px] @max-[520px]:max-sm:w-[calc(50%-58px)]';
const NARROW_LINK_AT = [
  '@max-[520px]:left-[32px] @max-[520px]:max-sm:left-[36px]',
  '@max-[520px]:left-[calc(50%+20px)] @max-[520px]:max-sm:left-[calc(50%+22px)]',
] as const;

/** What an analysis takes in and gives back, across the whole row. */
export function AnalysisPicture(): React.JSX.Element {
  return (
    <span
      aria-hidden="true"
      data-slot="setting-picture"
      className="relative flex w-full items-center gap-[10px] @max-[520px]:grid @max-[520px]:grid-cols-[1fr_auto_1fr] @max-[520px]:gap-0">
      {ANALYSIS_STAGES.map((stage, index) => (
        <Fragment key={stage.words}>
          {index === 0 ? null : (
            <Link className={cn(NARROW_LINK, NARROW_LINK_AT[index - 1])} />
          )}
          <span
            className={cn(
              'flex shrink-0 items-center gap-[8px] text-[12.5px] whitespace-nowrap text-muted-foreground @max-[520px]:flex-col @max-[520px]:gap-[4px] max-sm:text-[13px]',
              NARROW_STAGE[stage.narrow],
            )}>
            <Tile icon={stage.icon} />
            {stage.words}
          </span>
        </Fragment>
      ))}
    </span>
  );
}
