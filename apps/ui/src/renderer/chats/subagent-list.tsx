import { Bot } from 'lucide-react';

import { FoldChevron } from '../components/ui/fold-chevron';
import { Row, RowText } from '../components/ui/row';
import { cn } from '../components/ui/utils';
import { WRITTEN_NAME_CLASS } from '../components/ui/written-name';
import { useSecondNow } from '../components/use-second-tick';
import {
  type AgentThread,
  formatExactUsd,
  formatTokens,
} from './agent-activity';
import { SectionLabel } from './block-shell';
import { formatElapsed } from './live-row';
import {
  isSettledRunStatus,
  RunStatusIcon,
  RunStatusLabel,
  untrackedExplanation,
} from './run-status';
import {
  subagentFiguresView,
  useSubagentLiveFigures,
} from './subagent-figures';
import { useThreadFlag } from './thread-ui-memory';
import { countTools, type SubagentBlockEntry } from './transcript-groups';

/**
 * The delegates a thread has launched, rendered — the list behind the shelf's
 * sub-agent count.
 *
 * It lived inside `chat-header.tsx` while the count did, and moved out with it
 * when the count became a composer-shelf chip. A list renderer in the file of
 * the ONE surface that happens to draw it is how the shell rows and the task
 * rows each came to need extracting later; this one is extracted on the way
 * past rather than after the second caller appears.
 */

/**
 * Where the fold's state lives, so it survives the popover being reopened —
 * per thread, since which delegates are worth a second look is the thread's.
 */
const SETTLED_OPEN_FLAG = 'subagent-rows:settled-open';

/** The glyph that marks a delegate, wherever one is summarized. */
export function SubagentIcon({
  className,
}: {
  className?: string;
}): React.JSX.Element {
  return (
    <Bot aria-hidden="true" className={cn('size-3.5 shrink-0', className)} />
  );
}

/**
 * Running first, then the unfinished ones that are not running (untracked,
 * waiting), then the finished; inside each group in launch order, oldest first.
 * The one order every list of one thread's sub-agents draws them in.
 */
export function orderSubagentThreads(
  threads: readonly AgentThread[],
): AgentThread[] {
  return orderSubagents(threads, (thread) => thread);
}

/** {@link orderSubagentThreads} for a list of anything that carries a sub-agent thread. */
export function orderSubagents<T>(
  items: readonly T[],
  threadOf: (item: T) => AgentThread,
): T[] {
  const rank = (thread: AgentThread): number =>
    thread.status === 'running' ? 0 : isSettledRunStatus(thread.status) ? 2 : 1;
  const launchedAt = (thread: AgentThread): number | null => {
    const at = Date.parse(thread.subagent?.createdAt ?? '');
    return Number.isFinite(at) ? at : null;
  };
  return items
    .map((item, index) => ({
      item,
      thread: threadOf(item),
      index,
      at: launchedAt(threadOf(item)),
    }))
    .sort((a, b) => {
      const byRank = rank(a.thread) - rank(b.thread);
      if (byRank !== 0) {
        return byRank;
      }
      if (a.at !== null && b.at !== null && a.at !== b.at) {
        return a.at - b.at;
      }
      return a.index - b.index;
    })
    .map((entry) => entry.item);
}

/** How long a running sub-agent has worked so far, ticking. */
function SubagentClock({ since }: { since: number }): React.JSX.Element {
  return <>{formatElapsed(Math.max(0, useSecondNow(true) - since))}</>;
}

/**
 * What one sub-agent's row states under its name: its type, model, how long it
 * has worked (ticking while it runs, the CLI's own figure once it ended), the
 * tokens its model spent, its tool calls and its cost — each only when
 * something measured it, from the reading the transcript's card draws.
 */
export function SubagentFacts({
  block,
  running,
  className,
}: {
  block: SubagentBlockEntry;
  running: boolean;
  /** Its indent, so it starts under the row's name. */
  className?: string;
}): React.JSX.Element | null {
  const view = subagentFiguresView(block, useSubagentLiveFigures(block.id));
  const launchedAt = Date.parse(block.createdAt);
  const toolCount = block.durableToolCalls ?? countTools(block.entries);
  const took =
    !running && block.durationMs !== null && block.durationMs > 0
      ? formatElapsed(block.durationMs)
      : null;
  const identity: { slot: string; text: React.ReactNode }[] = [];
  if (block.kind !== null) {
    identity.push({ slot: 'subagent-row-kind', text: block.kind });
  }
  if (block.model !== null) {
    identity.push({ slot: 'subagent-row-model', text: block.model });
  }
  const parts: { slot: string; text: React.ReactNode }[] = [];
  if (running && Number.isFinite(launchedAt)) {
    parts.push({
      slot: 'subagent-row-elapsed',
      text: <SubagentClock since={launchedAt} />,
    });
  } else if (took !== null) {
    parts.push({ slot: 'subagent-row-elapsed', text: took });
  }
  if (view.tokensProcessed !== null) {
    parts.push({
      slot: 'subagent-row-tokens',
      text: `${formatTokens(view.tokensProcessed)} tokens`,
    });
  }
  if (toolCount > 0) {
    parts.push({
      slot: 'subagent-row-tools',
      text: `${toolCount} ${toolCount === 1 ? 'tool' : 'tools'}`,
    });
  }
  if (view.costUsd !== null) {
    parts.push({
      slot: 'subagent-row-cost',
      text: `≈${formatExactUsd(view.costUsd)}`,
    });
  }
  if (identity.length === 0 && parts.length === 0) {
    return null;
  }
  return (
    <div
      data-slot="subagent-row-facts"
      className={cn(
        'flex min-w-0 flex-col text-[12px] max-sm:text-[13px] text-muted-foreground tabular-nums',
        className,
      )}>
      {[identity, parts]
        .filter((line) => line.length > 0)
        .map((line) => (
          <p key={line[0]!.slot} className="m-0 min-w-0 truncate">
            {line.map((part, index) => (
              <span key={part.slot}>
                {index === 0 ? null : (
                  <span aria-hidden="true" className="text-hint">
                    {' · '}
                  </span>
                )}
                <span data-slot={part.slot}>{part.text}</span>
              </span>
            ))}
          </p>
        ))}
    </div>
  );
}

/**
 * One sub-agent's row: its status glyph, its name, its status in words, and
 * under them what it is and what it has spent ({@link SubagentFacts}).
 *
 * The ONE row for a sub-agent wherever one thread's sub-agents are listed —
 * the shelf chip's list and the agents panel — so the two cannot come to say
 * different things about the same delegate.
 */
export function SubagentRow({
  thread,
  onOpen,
}: {
  thread: AgentThread;
  onOpen?: (subagentId: string) => void;
}): React.JSX.Element {
  const untracked = thread.status === 'untracked';
  return (
    <li
      data-slot="subagent-row"
      data-subagent-status={thread.status}
      className="flex min-w-0 flex-col gap-[2px] rounded-md px-1 py-0.5 text-xs max-sm:text-[13px] text-muted-foreground">
      <Row gap={1.5}>
        <span
          data-slot={untracked ? 'untracked-status' : undefined}
          className="flex w-[14px] shrink-0 justify-center"
          title={
            untracked
              ? untrackedExplanation(thread.processEnded === true)
              : undefined
          }>
          <RunStatusIcon status={thread.status} />
        </span>
        {onOpen === undefined ? (
          <RowText className="flex-1 text-foreground">{thread.label}</RowText>
        ) : (
          <button
            type="button"
            // `text-xs max-sm:text-[13px] font-normal` is an OVERRIDE, not decoration:
            // `styles/global.css` gives every bare `button` the base 15px at
            // medium weight, so without it this row would render half again the
            // size of the status word beside it.
            className="min-w-0 flex-1 truncate rounded text-left text-xs max-sm:text-[13px] font-normal text-foreground transition-colors hover:underline"
            title={`Open ${thread.label}'s timeline and conversation`}
            onClick={() => onOpen(thread.id)}>
            {thread.label}
          </button>
        )}
        <RunStatusLabel status={thread.status} className="shrink-0" />
      </Row>
      {thread.subagent === undefined ? null : (
        <SubagentFacts
          block={thread.subagent}
          running={thread.status === 'running'}
          className="pl-[20px]"
        />
      )}
    </li>
  );
}

/**
 * Every delegate this thread has launched — the LIVE ones listed, the finished
 * ones counted behind a fold that is shut by default — in
 * {@link orderSubagentThreads}' order.
 *
 * Each states its own status through the app's one status vocabulary
 * ({@link RunStatusIcon}), so a delegate that finished, one that failed and one
 * still working are told apart the same way in the shelf and the agents panel,
 * which both draw this list.
 *
 * SETTLED is `isSettledRunStatus`, not `status !== 'running'`: a delegate that
 * is `held`, `pending` or waiting on an answer has not finished, and hiding it
 * behind a control captioned "finished" would put the one row that cannot
 * advance without the user out of sight.
 *
 * The fold is remembered per thread (`useThreadFlag`) unless the caller owns
 * it (`fold`): the shelf's popover is mounted afresh on every open, while the
 * agents panel keeps one fold per conversation.
 *
 * The empty case is a SENTENCE rather than an empty box: a panel with nothing
 * in it reads as a readout that failed to load.
 */
export function SubagentRows({
  threads,
  onOpen,
  fold,
  foldSettled = true,
  settledCaption = (count) => `${count} finished`,
}: {
  threads: readonly AgentThread[];
  /**
   * Show one delegate's own timeline and conversation, by the id of the tool
   * call that launched it. Absent leaves the rows as plain text — the list
   * never invents a surface it was not given.
   */
  onOpen?: (subagentId: string) => void;
  /** The fold's state when the caller keeps it; absent keeps it per thread. */
  fold?: { open: boolean; onToggle: () => void };
  /**
   * Whether the finished rows sit behind their own fold. Off when the list is
   * itself inside a fold captioned with the finished count.
   */
  foldSettled?: boolean;
  /** The fold's caption for `count` finished delegates. */
  settledCaption?: (count: number) => string;
}): React.JSX.Element {
  const [rememberedOpen, setRememberedOpen] = useThreadFlag(
    SETTLED_OPEN_FLAG,
    false,
  );
  if (threads.length === 0) {
    return (
      <p className="text-[12px] max-sm:text-[13px] text-muted-foreground">
        No sub-agents yet — this chat&rsquo;s agent has delegated nothing.
      </p>
    );
  }
  const ordered = orderSubagentThreads(threads);
  const settledOpen = fold?.open ?? rememberedOpen;
  const toggleSettled =
    fold?.onToggle ?? (() => setRememberedOpen((open) => !open));
  const live = foldSettled
    ? ordered.filter((thread) => !isSettledRunStatus(thread.status))
    : ordered;
  const settled = foldSettled
    ? ordered.filter((thread) => isSettledRunStatus(thread.status))
    : [];
  return (
    <ul className="m-0 flex list-none flex-col gap-1 p-0">
      {live.map((thread) => (
        <SubagentRow key={thread.id} thread={thread} onOpen={onOpen} />
      ))}
      {settled.length > 0 ? (
        <li className="flex flex-col gap-1">
          <button
            type="button"
            aria-expanded={settledOpen}
            onClick={toggleSettled}
            // `font-normal` for the reason the row label carries it:
            // global.css's base `button` rule would otherwise weight this
            // heavier than the rows it is counting.
            className="flex items-center gap-1.5 rounded px-1 text-left text-xs max-sm:text-[13px] font-normal text-muted-foreground transition-colors hover:text-foreground">
            <FoldChevron open={settledOpen} className="size-3" />
            <span>{settledCaption(settled.length)}</span>
          </button>
          {settledOpen ? (
            <ul className="m-0 flex list-none flex-col gap-1 p-0 pl-4">
              {settled.map((thread) => (
                <SubagentRow key={thread.id} thread={thread} onOpen={onOpen} />
              ))}
            </ul>
          ) : null}
        </li>
      ) : null}
    </ul>
  );
}

/** One agent's delegates, as a surface that draws several agents' at once. */
export interface AgentSubagentGroup {
  /** The agent card's id — the React key, and what the caller grouped by. */
  agentId: string;
  /** What to call that agent on screen. */
  agentName: string;
  threads: readonly AgentThread[];
}

/**
 * Several agents' delegates, one BLOCK each under the name of the agent that
 * launched them — the shelf's Sub-agents list for a TEAM run.
 *
 * REPORTED as "in team we should see subagents list in chip divided by
 * block by agent, same as for todo": the chip flattened every node's delegates
 * into one run, so a Reviewer's reviewers and an Engineer's explorers arrived
 * as one list with nothing saying whose each was. This is the task chip's
 * arrangement (`TaskGroupRows`) applied to the list beside it, so the two
 * popovers on one shelf read the same way.
 *
 * A heading counts that agent's delegates still RUNNING — the same reading the
 * chip's own figure takes, so the headings add up to the number on the chip.
 * Each block is an ordinary {@link SubagentRows}, fold included, so an agent
 * whose delegates have all finished reads as one line under its name.
 */
export function SubagentGroupRows({
  groups,
  onOpen,
}: {
  groups: readonly AgentSubagentGroup[];
  onOpen?: (subagentId: string) => void;
}): React.JSX.Element {
  return (
    <div data-slot="subagent-groups" className="flex flex-col gap-3">
      {groups.map((group) => {
        const running = group.threads.filter(
          (thread) => thread.status === 'running',
        ).length;
        return (
          <section key={group.agentId} data-slot="subagent-group">
            <SectionLabel>
              <span className="flex items-baseline gap-2">
                <span
                  data-slot="subagent-group-agent"
                  className={cn('min-w-0 flex-1 truncate', WRITTEN_NAME_CLASS)}>
                  {group.agentName}
                </span>
                {running === 0 ? null : (
                  <span className="shrink-0 normal-case tabular-nums">
                    {running} working
                  </span>
                )}
              </span>
            </SectionLabel>
            <SubagentRows threads={group.threads} onOpen={onOpen} />
          </section>
        );
      })}
    </div>
  );
}
