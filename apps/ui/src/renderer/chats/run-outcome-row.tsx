import { GitPullRequest } from 'lucide-react';
import { Fragment } from 'react';

import type { PullRequestRefResult } from '../../shared/contracts';
import { pullRequestLabel } from '../../shared/pull-request-ref';
import { EventRow } from '../components/transcript-card';
import { FoldChevron } from '../components/ui/fold-chevron';
import { cn } from '../components/ui/utils';
import { MarkdownContent } from './markdown-content';
import { ThreadPullRequestRow } from './pull-request-row';
import { formatClockTime, formatDateTime } from './relative-time';
import { AcceptanceBadge, outcomeSegments } from './run-outcome';
import type { RunOutcomePayload } from './run-outcome-payload';
import { useThreadFlag } from './thread-ui-memory';

/**
 * Where one pull request stood when a team agent recorded it
 * (`record_outcome`), as its event line in the recording agent's flow or its
 * call's card. A later outcome of the same pull request supersedes this one:
 * the line stays, dimmed and tagged, since the transcript is the history.
 *
 * The line names the pull request, its title when GitHub answered, and the
 * verdict; a press opens the whole record and the pull request's link row.
 */
export function RunOutcomeRow({
  outcome,
  author,
  superseded,
  showRepo,
  pullRequest = null,
  recordedAt = null,
  memoryKey,
}: {
  outcome: RunOutcomePayload;
  /** The recording agent's name, or null when the row is drawn under it already. */
  author: string | null;
  superseded: boolean;
  /** Prefix the repository, for a thread whose pull requests span several. */
  showRepo: boolean;
  /** What GitHub said about the pull request, when the surface asked. */
  pullRequest?: PullRequestRefResult | null;
  /** When the row was written. */
  recordedAt?: string | null;
  /** Where the fold is remembered within the thread. */
  memoryKey?: string;
}): React.JSX.Element {
  const [open, setOpen] = useThreadFlag(memoryKey, false);
  const words = outcomeSegments(outcome);
  const name = pullRequestLabel(
    {
      owner: outcome.prOwner,
      repo: outcome.prRepo,
      number: outcome.prNumber,
      url: outcome.prUrl,
    },
    showRepo,
  );
  const info = pullRequest?.pullRequest ?? null;
  const figures = [words.draft, words.rounds, words.questions].join(' · ');
  const recorded = recordedAt === null ? '' : formatDateTime(recordedAt);
  const facts: { label: string; value: string }[] = [
    { label: 'Status', value: words.draft },
    {
      label: 'Review rounds',
      value:
        outcome.reviewRounds === null
          ? 'Not measured'
          : String(outcome.reviewRounds),
    },
    { label: 'Questions asked', value: String(outcome.questionsAsked) },
    ...(recorded === '' ? [] : [{ label: 'Recorded', value: recorded }]),
  ];
  return (
    <div
      data-slot="run-outcome"
      className={cn('min-w-0', superseded && 'opacity-70')}>
      <EventRow
        icon={<GitPullRequest aria-hidden="true" />}
        time={recordedAt === null ? null : formatClockTime(recordedAt)}>
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
          title={open ? 'Hide the outcome' : 'Show the outcome'}
          className="flex max-w-full min-w-0 items-center gap-1.5 text-left max-sm:min-h-touch max-sm:flex-wrap text-[12.5px] font-normal hover:text-foreground focus-outline max-sm:text-[13px]">
          <b className="shrink-0">
            {author === null ? 'Pull request' : `${author} · pull request`}
          </b>
          <span className="shrink-0 text-foreground">
            {' — '}
            {name}
          </span>
          {info === null ? null : (
            <span data-slot="run-outcome-title" className="min-w-0 truncate">
              {info.title}
            </span>
          )}
          <span className="min-w-0 shrink-[4] truncate text-muted-foreground">
            {figures}
          </span>
          <AcceptanceBadge acceptance={outcome.acceptance} muted={superseded} />
          {superseded ? (
            <span className="shrink-0 italic">superseded</span>
          ) : null}
          <FoldChevron open={open} className="size-3.5" />
        </button>
      </EventRow>
      {open ? (
        <div
          data-slot="run-outcome-detail"
          className="mt-1 flex min-w-0 flex-col gap-2 pl-[22px]">
          {outcome.summary === null ? null : (
            <div className="text-sm text-foreground">
              <MarkdownContent content={outcome.summary} />
            </div>
          )}
          <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
            {facts.map((fact) => (
              <Fragment key={fact.label}>
                <dt className="opacity-70">{fact.label}</dt>
                <dd className="m-0 min-w-0 break-words text-foreground">
                  {fact.value}
                </dd>
              </Fragment>
            ))}
          </dl>
          <ThreadPullRequestRow
            result={
              pullRequest ?? {
                ref: {
                  owner: outcome.prOwner,
                  repo: outcome.prRepo,
                  number: outcome.prNumber,
                  url: outcome.prUrl,
                },
                pullRequest: null,
              }
            }
            showRepo={showRepo}
          />
        </div>
      ) : null}
    </div>
  );
}
