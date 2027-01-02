import { GitMerge, Info } from 'lucide-react';

import { FoldChevron } from '../components/ui/fold-chevron';
import { PHONE_TOUCH_REACH_TALL_CLASS } from '../components/ui/touch-reach';
import { cn } from '../components/ui/utils';
import type {
  PullRequestMergedNote,
  PullRequestNews,
} from './pull-request-news-payload';
import { useThreadFlag } from './thread-ui-memory';

const NAMED_CHECKS = 3;

function headline(news: PullRequestNews): string {
  if (news.passed) {
    return `Checks passed on ${news.label}`;
  }
  if (news.failed.length === 0) {
    return `Conflict on ${news.label}`;
  }
  return news.conflict
    ? `CI failed and conflict on ${news.label}`
    : `CI failed on ${news.label}`;
}

function said(news: PullRequestNews): string {
  const names = news.failed.slice(0, NAMED_CHECKS).join(', ');
  const more = news.failed.length - NAMED_CHECKS;
  const what = more > 0 ? `${names} and ${more} more` : names;
  const sent =
    news.maxTries === null
      ? 'Sent to the agent'
      : `Sent to the agent, try ${news.try} of ${news.maxTries}`;
  return what === '' ? sent : `${what}. ${sent}`;
}

function PullRequestNewsLine({
  news,
  time,
  memoryKey,
}: {
  news: PullRequestNews;
  time: string;
  memoryKey: string;
}): React.JSX.Element {
  const [open, setOpen] = useThreadFlag(memoryKey, false);
  return (
    <div data-slot="pull-request-news" className="flex min-w-0 flex-col gap-1">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((was) => !was)}
        className={cn(
          'focus-outline flex w-full min-w-0 items-start gap-2 rounded-sm py-[3px] text-left text-[12.5px] leading-[18px] font-normal text-muted-foreground',
          PHONE_TOUCH_REACH_TALL_CLASS,
        )}>
        <Info
          aria-hidden="true"
          className="mt-[2px] size-[14px] shrink-0 text-hint"
        />
        <span className="min-w-0 flex-1 break-words">
          <b className="font-medium text-foreground">{headline(news)}</b> —{' '}
          {said(news)}
        </span>
        <span className="flex shrink-0 items-center gap-[6px] text-[12px] text-hint tabular-nums">
          {time}
          <FoldChevron open={open} className="size-3" />
        </span>
      </button>
      {open ? (
        <pre className="m-0 ml-[22px] min-w-0 rounded-lg bg-muted px-[11px] py-[9px] font-mono text-[11.5px] leading-[17px] wrap-anywhere whitespace-pre-wrap text-foreground">
          {news.text}
        </pre>
      ) : null}
    </div>
  );
}

/** What Geniro told the agent about its pull requests: one quiet line each, opening on the exact words. */
export function PullRequestNewsRow({
  news,
  time,
  memoryKey,
}: {
  news: readonly PullRequestNews[];
  time: string;
  memoryKey: string;
}): React.JSX.Element {
  return (
    <div className="flex min-w-0 flex-col gap-[6px]">
      {news.map((entry) => (
        <PullRequestNewsLine
          key={`${entry.delivery}:${entry.url}`}
          news={entry}
          time={time}
          memoryKey={`${memoryKey}:${entry.url}`}
        />
      ))}
    </div>
  );
}

const MERGED_HOW: Record<PullRequestMergedNote['how'], string> = {
  squashed: 'squashed into',
  merged: 'merged into',
  rebased: 'rebased onto',
};

/** The user's own Merge, in the line and place of the news about the same pull request. */
export function PullRequestMergedRow({
  merged,
  time,
}: {
  merged: PullRequestMergedNote;
  time: string;
}): React.JSX.Element {
  return (
    <div
      data-slot="pull-request-merged"
      className="flex min-w-0 items-start gap-2 py-[3px] text-[12.5px] leading-[18px] text-muted-foreground">
      <GitMerge
        aria-hidden="true"
        className="mt-[2px] size-[14px] shrink-0 text-violet"
      />
      <span className="min-w-0 flex-1 wrap-anywhere">
        <b className="font-medium text-foreground">Merged {merged.label}</b> —{' '}
        {MERGED_HOW[merged.how]} {merged.base}
        {merged.skippedReview ? ' without a review' : ''}, by you
      </span>
      <span className="shrink-0 text-[12px] text-hint tabular-nums">
        {time}
      </span>
    </div>
  );
}
