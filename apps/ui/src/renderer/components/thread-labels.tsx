import { cva } from 'class-variance-authority';
import {
  Bot,
  Flag,
  Folder,
  GitMerge,
  GitPullRequest,
  GitPullRequestClosed,
  GitPullRequestDraft,
  type LucideIcon,
  Users,
} from 'lucide-react';

import type { ProfileColor } from '../../shared/contracts';
import { pullRequestLabel } from '../../shared/pull-request-ref';
import type { RunStatusKind } from '../chats/run-status';
import { taskStatusMeta } from '../tasks/task-status';
import { PaletteDot } from './ui/palette-dot';
import { Tag } from './ui/tag';
import { cn } from './ui/utils';

/** Where a thread stands for the user, which colours its card and its status chip. */
export type ThreadAttention =
  | 'blocked'
  | 'working'
  | 'monitoring'
  | 'question'
  | 'quiet'
  | 'inactive'
  | 'done';

/** The words of a thread whose agent raised a flag for the user. */
export const DECIDING_TEXT = 'Needs your decision';

/** Those words where a row has no room for them, as the phone's header pill reads them. */
export const DECIDING_SHORT_TEXT = 'Decide';

/** The tone of a flag's glyph-only label: the hue on the glyph and the fill. */
export const DECIDING_CHIP_TONE = 'bg-attention-soft text-attention';

/**
 * How a thread's flag is drawn: `alone` when nothing it started still runs,
 * so the flag is its state (the flag glyph and "Needs your decision"), and
 * `beside` when it still works, waits on a monitor or a command, whose live
 * state is drawn as without a flag and the flag as a label next to it.
 */
export type ThreadFlagMark = 'alone' | 'beside';

/**
 * A flag standing beside a thread's live state, as a label: the flag glyph
 * alone on the flag's tint, so it shares one row with the longest live state
 * and the agent, as the phone's header draws it beside its live word; its
 * words are its tooltip and what a screen reader hears.
 */
export function DecisionLabel({ slot }: { slot: string }): React.JSX.Element {
  return (
    <Tag
      data-slot={slot}
      title={DECIDING_TEXT}
      className={cn('shrink-0 px-1.5 py-0', DECIDING_CHIP_TONE)}>
      <Flag aria-hidden="true" className="size-3 shrink-0" />
      <span className="sr-only">{DECIDING_TEXT}</span>
    </Tag>
  );
}

/** The board card a thread works, shown on it as a label. */
export interface ThreadCardBoardCard {
  identifier: string | null;
  title: string;
  status: string;
}

/**
 * The one set of tones a thread's status chip takes on every surface: the
 * hue on the fill and on a glyph inside, the words in ink. A flag drawn alone
 * takes the flag's fill.
 */
export const threadStatusChipVariants = cva(
  'shrink-0 px-1.5 py-0 font-medium text-foreground',
  {
    variants: {
      attention: {
        blocked: 'bg-destructive-soft [&_svg]:text-destructive',
        working: 'bg-info-soft [&_svg]:text-info',
        monitoring: 'bg-info-soft [&_svg]:text-info',
        question: 'bg-attention-soft [&_svg]:text-attention',
        quiet: 'bg-muted text-muted-foreground',
        inactive: 'bg-muted text-muted-foreground',
        done: 'bg-success-soft [&_svg]:text-success',
      } satisfies Record<ThreadAttention, string>,
      flagAlone: {
        true: 'bg-attention-soft text-foreground [&_svg]:text-attention',
        false: '',
      },
    },
    defaultVariants: { flagAlone: false },
  },
);

/** A thread's status in words, tinted by where it stands. */
export function ThreadStatusChip({
  attention,
  slot,
  flagAlone = false,
  className,
  children,
}: {
  attention: ThreadAttention;
  slot: string;
  /** A flag its agent raised stands alone as the thread's state (`ThreadFlagMark` `alone`). */
  flagAlone?: boolean;
  className?: string;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <Tag
      data-slot={slot}
      className={cn(
        threadStatusChipVariants({ attention, flagAlone }),
        className,
      )}>
      {children}
    </Tag>
  );
}

/** The board card a thread works: its column's glyph and its identifier. */
export function BoardCardLabel({
  card,
  slot = 'thread-card-board-card',
}: {
  card: ThreadCardBoardCard;
  slot?: string;
}): React.JSX.Element {
  const meta = taskStatusMeta(card.status);
  const Icon = meta.icon;
  return (
    <Tag
      data-slot={slot}

      title={`${card.identifier ?? 'Board card'} · ${card.title} · ${meta.label}`}
      className="max-w-24 shrink-0 gap-1 px-1.5 py-0 font-normal">
      <Icon
        aria-hidden="true"
        className={cn('size-3.5 shrink-0', meta.className)}
      />
      <span className="truncate font-mono tabular-nums">
        {card.identifier ?? card.title}
      </span>
    </Tag>
  );
}

/** One of a thread's labels — its agent or team, its project — as a glyph and a word. */
export function ThreadLabelChip({
  slot,
  icon,
  text,
  mark,
  title,
  yields,
  besideFlag = false,
}: {
  slot: string;
  icon: LucideIcon;
  /** Drawn in the glyph's place, e.g. the project's colour dot. */
  mark?: React.ReactNode;
  text: string;
  title: string;
  /** Gives up its room first when the row runs out of it. */
  yields: boolean;
  /** Stands after a flag beside the live state: cut sooner, so the longest state, the flag and it keep one row. */
  besideFlag?: boolean;
}): React.JSX.Element {
  const Icon = icon;
  return (
    <Tag
      data-slot={slot}

      title={title}
      className={cn(
        'gap-1 px-1.5 py-0 font-normal',
        yields
          ? 'min-w-14 shrink'
          : besideFlag
            ? 'max-w-[min(7rem,35%)] shrink-0'
            : 'max-w-28 shrink-0',
      )}>
      {mark ?? <Icon aria-hidden="true" className="size-3 shrink-0" />}
      <span className="truncate">{text}</span>
    </Tag>
  );
}

export type ThreadPullRequestState = 'open' | 'merged' | 'closed' | 'draft';

/** A thread's pull request: its number, and its state where one is known. */
export interface ThreadPullRequest {
  number: number;
  state: ThreadPullRequestState | null;
  /** Where it opens, or null where the view does not know. */
  url: string | null;
}

const PULL_REQUEST_META: Record<
  ThreadPullRequestState,
  { word: string; icon: LucideIcon; className: string }
> = {
  open: { word: 'open', icon: GitPullRequest, className: 'text-warning' },
  draft: {
    word: 'draft',
    icon: GitPullRequestDraft,
    className: 'text-muted-foreground',
  },
  merged: { word: 'merged', icon: GitMerge, className: 'text-success' },
  closed: {
    word: 'closed',
    icon: GitPullRequestClosed,
    className: 'text-destructive',
  },
};

/** A thread's pull request as a label: its state's glyph and its number. */
export function PullRequestLabel({
  pullRequest,
  slot,
}: {
  pullRequest: ThreadPullRequest;
  slot: string;
}): React.JSX.Element {
  const meta =
    pullRequest.state === null ? null : PULL_REQUEST_META[pullRequest.state];
  const Icon = meta?.icon ?? GitPullRequest;
  const label = pullRequestLabel({
    owner: '',
    repo: '',
    number: pullRequest.number,
    url: pullRequest.url ?? undefined,
  });
  return (
    <Tag
      data-slot={slot}

      title={
        meta === null ? `Pull request ${label}` : `${label} · ${meta.word}`
      }
      className="shrink-0 gap-1 px-1.5 py-0 font-normal">
      <Icon
        aria-hidden="true"
        className={cn(
          'size-3.5 shrink-0',
          meta?.className ?? 'text-muted-foreground',
        )}
      />
      {meta === null ? null : <span className="sr-only">{meta.word}</span>}
      <span className="tabular-nums">{label}</span>
    </Tag>
  );
}

/** What a thread's labels row shows, as its node on the command center's graph does. */
export interface ThreadLabelsView {
  /** Where the thread stands, in its tint and words; null where the view does not know. */
  status: {
    attention: ThreadAttention;
    text: string;
    /** The run's own status glyph while it works or waits on a monitor, as its chat-list row draws it. */
    glyph?: RunStatusKind | null;
    /** A flag its agent raised for the user, standing (`ThreadFlagMark`); null or absent for none. */
    flag?: ThreadFlagMark | null;
  } | null;
  /** The agent's short name, or the team's name for a team run. */
  agentLabel: string | null;
  isTeam: boolean;
  boardCard: ThreadCardBoardCard | null;
  project: string | null;
  projectColor: ProfileColor | null;
}

/**
 * A thread's labels in one row — its status, agent or team, board card and
 * project with the project's colour as a dot — the row its node on the graph
 * and every card that heads a thread share. Each label's slot is `slot`
 * followed by what it is (`-status`, `-agent`, `-board-card`, `-project`).
 */
export function ThreadLabelsRow({
  view,
  slot,
  wrap = false,
  className,
}: {
  view: ThreadLabelsView;
  slot: string;
  /** Run onto further lines rather than cut the labels at the row's end. */
  wrap?: boolean;
  className?: string;
}): React.JSX.Element {
  return (
    <div
      data-slot={`${slot}-labels`}
      data-wrap={wrap || undefined}
      className={cn(
        'flex min-w-0 items-center gap-1',
        wrap ? 'flex-wrap' : 'overflow-hidden',
        className,
      )}>
      {view.status === null ? null : (
        <ThreadStatusChip
          attention={view.status.attention}
          slot={`${slot}-status`}
          flagAlone={view.status.flag === 'alone'}>
          {view.status.text}
        </ThreadStatusChip>
      )}
      {view.status?.flag === 'beside' ? (
        <DecisionLabel slot={`${slot}-flag`} />
      ) : null}
      {view.agentLabel === null ? null : (
        <ThreadLabelChip
          slot={`${slot}-agent`}
          icon={view.isTeam ? Users : Bot}
          text={view.agentLabel}
          title={
            view.isTeam ? `Team ${view.agentLabel}` : `Agent ${view.agentLabel}`
          }
          yields={false}
          besideFlag={view.status?.flag === 'beside'}
        />
      )}
      {view.boardCard === null ? null : (
        <BoardCardLabel card={view.boardCard} slot={`${slot}-board-card`} />
      )}
      {view.project === null ? null : (
        <ThreadLabelChip
          slot={`${slot}-project`}
          icon={Folder}
          mark={
            view.projectColor === null ? undefined : (
              <PaletteDot
                color={view.projectColor}
                size="md"
                data-slot={`${slot}-project-dot`}
              />
            )
          }
          text={view.project}
          title={`Project ${view.project}`}
          yields
        />
      )}
    </div>
  );
}
