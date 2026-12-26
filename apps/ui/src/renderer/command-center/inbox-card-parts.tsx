import { Bot, Check, Flag, Reply, Users } from 'lucide-react';
import { useContext } from 'react';

import { ClampedMarkdown } from '../chats/clamped-markdown';
import type { PublishedArtifact } from '../chats/published-artifact';
import { CompactPageList } from '../chats/question-attachments';
import { formatRelativeTime } from '../chats/relative-time';
import { ThreadContextReaderContext } from '../chats/thread-question-context';
import { AttentionBar } from '../components/attention-bar';
import type { ThreadIdentity } from '../components/thread-head';
import { PullRequestLabel } from '../components/thread-labels';
import { PaletteDot } from '../components/ui/palette-dot';
import { Tag } from '../components/ui/tag';
import { cn } from '../components/ui/utils';
import { ATTENTION_GROUP_LOOK } from './attention-kinds';
import type { AttentionGroup } from './use-attention-cards';

/** What an Inbox card is about, which its status line names. */
export type InboxStatusKind =
  | 'decision'
  | 'finished'
  | 'failed'
  | 'question'
  | 'approval'
  | 'unsent'
  | 'item';

const STATUS: Record<InboxStatusKind, { word: string; group: AttentionGroup }> =
  {
    decision: { word: 'Needs decision', group: 'decisions' },
    finished: { word: 'Finished', group: 'finished' },
    failed: { word: 'Failed', group: 'failed' },
    question: { word: 'Question', group: 'questions' },
    approval: { word: 'Approval', group: 'approvals' },
    unsent: { word: 'Not sent', group: 'unsent' },
    item: { word: 'Yours', group: 'yours' },
  };

const STATUS_LINE_CLASS =
  'flex min-w-0 items-center gap-[8px] pr-[34px] text-[12px] leading-5 text-muted-foreground max-sm:pr-[42px]';

function StatusTag({ kind }: { kind: InboxStatusKind }): React.JSX.Element {
  const { word, group } = STATUS[kind];
  const { icon: Icon, hue } = ATTENTION_GROUP_LOOK[group];
  return (
    <Tag variant="kind" hue={hue} icon={<Icon />}>
      {word}
    </Tag>
  );
}

function StatusAge({ at }: { at: string }): React.JSX.Element {
  return (
    <time
      dateTime={at}
      data-slot="inbox-card-age"
      className="ml-auto shrink-0 pl-1 text-hint tabular-nums">
      {formatRelativeTime(at)}
    </time>
  );
}

/** The status line of a card no thread stands behind: its kind, a few words and its age. */
export function InboxCardStatus({
  kind,
  text,
  at,
}: {
  kind: InboxStatusKind;
  text: string;
  at: string;
}): React.JSX.Element {
  return (
    <div
      data-slot="inbox-card-status"
      data-kind={kind}
      className={STATUS_LINE_CLASS}>
      <StatusTag kind={kind} />
      <span className="min-w-0 truncate">{text}</span>
      <StatusAge at={at} />
    </div>
  );
}

/**
 * An Inbox card's top: one status line — the kind's glyph and word in its hue,
 * the agent or team, the project with its dot, the age — then the thread's
 * title on up to two lines and its pull request.
 */
export function InboxCardTop({
  kind,
  identity,
  at,
  action,
}: {
  kind: InboxStatusKind;
  identity: ThreadIdentity;
  at: string | null;
  /** The card's one press on the status line, after the age. */
  action?: React.ReactNode;
}): React.JSX.Element {
  const Face = identity.isTeam ? Users : Bot;
  return (
    <div data-slot="inbox-card-top" className="flex min-w-0 flex-col gap-[6px]">
      <div
        data-slot="inbox-card-status"
        data-kind={kind}
        className={STATUS_LINE_CLASS}>
        <StatusTag kind={kind} />
        {identity.agentLabel === null ? null : (
          <span
            data-slot="inbox-card-agent"
            className="flex min-w-0 shrink items-center gap-1">
            <Face aria-hidden="true" className="size-3 shrink-0" />
            <span className="truncate">{identity.agentLabel}</span>
          </span>
        )}
        {identity.project === null ? null : (
          <span
            data-slot="inbox-card-project"
            className="flex min-w-0 shrink-[2] items-center gap-1">
            {identity.projectColor === null ? null : (
              <PaletteDot color={identity.projectColor} size="sm" />
            )}
            <span className="truncate">{identity.project}</span>
          </span>
        )}
        {at === null ? null : <StatusAge at={at} />}
        {action === undefined ? null : (
          <span
            data-slot="inbox-card-action"
            className={cn('shrink-0', at === null && 'ml-auto')}>
            {action}
          </span>
        )}
      </div>
      <h3
        data-slot="inbox-card-title"
        title={identity.title}
        className="line-clamp-2 text-[16.5px] leading-snug font-semibold text-foreground">
        {identity.title}
      </h3>
      {identity.pullRequest === null ? null : (
        <div className="flex min-w-0">
          <PullRequestLabel
            pullRequest={identity.pullRequest}
            slot="inbox-card-pull-request"
          />
        </div>
      )}
    </div>
  );
}

const SECTION_LABEL_CLASS =
  'flex items-center gap-[5px] text-[11.5px] font-semibold tracking-[.02em] text-muted-foreground';

/** How much of a marked answer a card shows before Show full answer. */
const ANSWER_LINES = 6;

export interface InboxCardSummary {
  text: string;
  folded: boolean;
  /** The agent marked `text` as the answer. */
  answered?: boolean;
  /** What the agent wrote after the answer without marking it. */
  later?: string | null;
  /** Set when `text` was read from the thread's newest reply rather than its recorded outcome. */
  updatedAt?: string | null;
}

/**
 * What happened and what is needed from the user: the agent's own summary,
 * then what it said the user must decide or do, or that nothing is needed.
 * `needsYou` null — the agent did not say — draws neither. Once the user
 * answered (`reply`), their answer stands where the decision stood.
 */
export function InboxCardOutcome({
  summary,
  needsYou,
  reply = null,
  memoryKey,
}: {
  /** Markdown; a recorded summary is short, a message of the agent's is folded. */
  summary: InboxCardSummary | null;
  needsYou: string | null;
  /** The user's message to the thread written after its outcome. */
  reply?: { text: string; at: string } | null;
  memoryKey?: string;
}): React.JSX.Element | null {
  const asked = reply === null ? (needsYou?.trim() ?? null) : null;
  const replied = reply === null ? null : firstLine(reply.text);
  if (summary === null && asked === null && replied === null) {
    return null;
  }
  const updatedAt = summary?.updatedAt ?? null;
  const later = plainFirstLine(summary?.later ?? null);
  return (
    <div
      data-slot="inbox-card-outcome"
      className="flex min-w-0 flex-col gap-[10px]">
      {summary === null ? null : (
        <section
          data-slot="inbox-card-what-happened"
          className="flex min-w-0 flex-col gap-1">
          <h4 className={SECTION_LABEL_CLASS}>
            {summary.answered === true ? (
              <>
                <Check
                  aria-hidden="true"
                  className="size-[13px] text-success"
                />
                Answer
              </>
            ) : (
              'What happened'
            )}
            {updatedAt === null ? null : (
              <time
                dateTime={updatedAt}
                data-slot="inbox-card-updated"
                className="font-normal text-hint">
                · Updated {formatRelativeTime(updatedAt)}
              </time>
            )}
          </h4>
          {summary.folded ? (
            <ClampedMarkdown
              text={summary.text}
              lines={summary.answered === true ? ANSWER_LINES : 3}
              slot="inbox-card-summary"
              more={summary.answered === true ? 'Show full answer' : undefined}
              className="text-[15.5px] leading-[1.45] text-foreground"
              toggleClassName="text-[12px]"
              memoryKey={memoryKey}
            />
          ) : (
            <p className="text-[15.5px] leading-[1.45] wrap-anywhere text-foreground">
              {summary.text}
            </p>
          )}
          {later === null ? null : (
            <p
              data-slot="inbox-card-later"
              title={summary.later ?? undefined}
              className="flex min-w-0 items-center gap-1.5 text-[13px] text-muted-foreground">
              <span className="shrink-0">Since then:</span>
              <span className="min-w-0 truncate">{later}</span>
            </p>
          )}
        </section>
      )}
      {replied === null || reply === null ? null : (
        <p
          data-slot="inbox-card-your-reply"
          title={reply.text}
          className="flex min-w-0 items-center gap-1.5 text-[13px] text-muted-foreground">
          <Reply aria-hidden="true" className="size-4 shrink-0" />
          <span className="shrink-0">Your reply:</span>
          <span className="min-w-0 truncate text-foreground">
            {replied === '' ? 'a picture' : replied}
          </span>
          <time dateTime={reply.at} className="ml-auto shrink-0 pl-1 text-hint">
            {formatRelativeTime(reply.at)}
          </time>
        </p>
      )}
      {asked === null ? null : asked === '' ? (
        <p
          data-slot="inbox-card-no-action"
          className="flex items-center gap-1.5 text-[13px] text-muted-foreground">
          <Check aria-hidden="true" className="size-4 shrink-0 text-success" />
          No action needed from you
        </p>
      ) : (
        <section
          data-slot="inbox-card-needs-you"
          className="relative flex min-w-0 flex-col gap-1 rounded-lg bg-attention-soft py-[10px] pr-[12px] pl-[14px]">
          <AttentionBar inset="card" />
          <h4 className={SECTION_LABEL_CLASS}>
            <Flag aria-hidden="true" className="size-[13px] text-attention" />
            Needs your decision
          </h4>
          <p className="text-[16px] leading-[1.4] font-semibold wrap-anywhere text-foreground">
            {asked}
          </p>
        </section>
      )}
    </div>
  );
}

/** The pages in the order a card lists them: the main one first, then the listing's own, newest first. */
export function orderedPages(
  pages: readonly PublishedArtifact[],
  mainPage: string | null,
): PublishedArtifact[] {
  const main = pages.find((page) => page.artifactId === mainPage);
  return main === undefined
    ? [...pages]
    : [main, ...pages.filter((page) => page !== main)];
}

/**
 * The pages a thread published, each its compact page card: its kind as the
 * icon, Main on the first when there are several (the one its agent named,
 * else the newest); a press opens the page full screen.
 */
export function InboxCardPages({
  runId,
  pages,
  mainPage,
}: {
  runId: string;
  pages: readonly PublishedArtifact[];
  mainPage: string | null;
}): React.JSX.Element | null {
  const reader = useContext(ThreadContextReaderContext);
  if (reader === null || pages.length === 0) {
    return null;
  }
  return (
    <section
      data-slot="inbox-card-pages"
      className="flex min-w-0 flex-col gap-[6px]">
      <h4 className={SECTION_LABEL_CLASS}>
        Pages from this thread · open full screen
      </h4>
      <CompactPageList
        threadRunId={runId}
        pages={orderedPages(pages, mainPage)}
        markMain
      />
    </section>
  );
}

function plainFirstLine(text: string | null): string | null {
  const line = firstLine(text ?? '')
    .replace(/^#+\s*|[*_`]+/g, '')
    .trim();
  return line === '' ? null : line;
}

function firstLine(text: string): string {
  return text.trim().split('\n', 1)[0]?.trim() ?? '';
}
