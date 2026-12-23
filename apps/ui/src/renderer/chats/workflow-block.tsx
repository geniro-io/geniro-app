import { Circle, Waypoints, Workflow as WorkflowIcon } from 'lucide-react';
import { memo, useContext } from 'react';

import { PanelActionRow } from '../components/panel-link-row';
import { StateGlyph } from '../components/state-mark';
import { RowText } from '../components/ui/row';
import { Spinner } from '../components/ui/spinner';
import { cn } from '../components/ui/utils';
import { useSecondNow } from '../components/use-second-tick';
import { formatTokens } from './agent-activity';
import {
  BlockRequest,
  BlockResult,
  BlockStateMark,
  type BlockStatus,
  BlockStatusIcon,
  REVEALABLE_CARD_CLASS,
} from './block-shell';
import { formatElapsed, RunSettledContext } from './live-row';
import {
  SHELF_COMPACT_ONLY_CLASS,
  SHELF_COUNTER_CLASS,
  SHELF_LABEL_CLASS,
  SHELF_WIDE_ONLY_CLASS,
} from './shelf-chip';
import { useThreadOverride } from './thread-ui-memory';
import { workflowCardStatus, type WorkflowEntry } from './transcript-groups';
import { WorkFoldCard } from './work-fold-card';
import {
  type WorkflowAgentRow,
  type WorkflowAgentState,
  workflowTally,
} from './workflow-payload';

/**
 * A workflow's lifecycle in the block vocabulary — the same translation the
 * sub-agent block makes, so one ending is not spelled two ways on one screen.
 *
 * Exported because the chip and the panel row draw the same mark from it: a
 * workflow spinning above the composer and reading `completed` in the sidebar
 * is the disagreement this being one function prevents.
 */
export function workflowShellStatus(
  entry: WorkflowEntry,
  runSettledAt: number | 'unknown' | null,
): BlockStatus {
  switch (workflowCardStatus(entry, runSettledAt)) {
    case 'completed':
      return 'done';
    case 'failed':
      return 'error';
    case 'stopped':
      return 'stopped';
    default:
      return 'running';
  }
}

/**
 * The MARK beside one agent in the roster — a spinner while it is out, the
 * app's own status glyph once it is not.
 *
 * The colour is the state, on the rule the pull-request lists already follow:
 * a roster is scanned rather than read, and thirty rows each carrying the word
 * `done` is thirty times the ink of the thing the reader is actually looking
 * for, which is the one that failed.
 */
function AgentMark({
  state,
}: {
  state: WorkflowAgentState;
}): React.JSX.Element {
  if (state === 'running') {
    return <Spinner className="size-3 shrink-0" />;
  }
  return (
    <BlockStatusIcon
      status={state === 'failed' ? 'error' : 'done'}
      className="size-3 shrink-0"
    />
  );
}

/** What one agent spent, with a middot between each pair and nowhere else. */
function agentSpendParts(agent: WorkflowAgentRow): string[] {
  return [
    ...(agent.model === null ? [] : [agent.model]),
    ...(agent.tokens === null ? [] : [`${formatTokens(agent.tokens)} tokens`]),
    ...(agent.toolCalls === null || agent.toolCalls === 0
      ? []
      : [`${agent.toolCalls} tool${agent.toolCalls === 1 ? '' : 's'}`]),
    ...(agent.durationMs === null ? [] : [formatElapsed(agent.durationMs)]),
  ];
}

/** One agent of a step: its state, its label and what it spent, as an indented row. */
function AgentRow({ agent }: { agent: WorkflowAgentRow }): React.JSX.Element {
  const spend = agentSpendParts(agent);
  return (
    <li
      data-slot="workflow-agent"
      data-state={agent.state}
      className="flex min-h-[26px] items-center gap-[9px] pl-[23px] text-[12.5px] text-muted-foreground max-sm:flex-wrap max-sm:gap-y-0">
      <AgentMark state={agent.state} />
      <RowText
        className={cn(
          'flex-1',
          agent.state === 'failed' && 'text-destructive',
        )}>
        {agent.label ?? `agent ${agent.index}`}
      </RowText>
      {spend.length === 0 ? null : (
        <span
          data-slot="workflow-agent-spend"
          className="max-w-full min-w-0 shrink-0 text-[12px] text-hint tabular-nums max-sm:basis-full max-sm:pl-[23px] sm:truncate">
          {spend.join(' · ')}
        </span>
      )}
    </li>
  );
}

/** A step's state from its agents: failed beats running beats completed. */
function stepStatus(agents: readonly WorkflowAgentRow[]): BlockStatus {
  if (agents.some((agent) => agent.state === 'failed')) {
    return 'error';
  }
  if (agents.some((agent) => agent.state === 'running')) {
    return 'running';
  }
  return 'done';
}

function StepRow({
  phase,
  agents,
  memoryKey,
}: {
  phase: string | null;
  agents: readonly WorkflowAgentRow[];
  memoryKey: string;
}): React.JSX.Element {
  const [override, setOverride] = useThreadOverride(memoryKey);
  const open = override ?? false;
  const status = stepStatus(agents);
  const running = agents.filter((agent) => agent.state === 'running').length;
  const count = `${agents.length} agent${agents.length === 1 ? '' : 's'}${running > 0 ? ` · ${running} running` : ''}`;
  return (
    <li data-slot="workflow-step-item" className="min-w-0">
      <button
        type="button"
        data-slot="workflow-step"
        data-status={status}
        aria-expanded={open}
        aria-label={`Show the agents of ${phase ?? 'this step'}`}
        onClick={() => setOverride(!open)}
        className="flex min-h-[26px] w-full min-w-0 items-center gap-[9px] rounded-md text-left text-[13px] transition-colors duration-fast hover:bg-accent focus-outline">
        <span className="flex size-[14px] shrink-0 items-center justify-center">
          <StepMark status={status} />
        </span>
        <RowText
          className={cn(
            'flex-1',
            status === 'done' && 'text-hint line-through',
            status === 'running' && 'font-semibold text-foreground',
            status === 'error' && 'text-destructive',
          )}>
          {phase ?? 'Agents'}
        </RowText>
        <span className="shrink-0 text-[12px] whitespace-nowrap text-muted-foreground tabular-nums">
          {count}
        </span>
      </button>
      {open ? (
        <ul className="m-0 flex list-none flex-col p-0">
          {agents.map((agent) => (
            <AgentRow key={agent.index} agent={agent} />
          ))}
        </ul>
      ) : null}
    </li>
  );
}

/**
 * The roster, grouped by the phase each agent is in: one row per step with its
 * agent count at the right, its agents under it when the row is opened. Sorted
 * by {@link WorkflowAgentRow.index} rather than left in arrival order: the CLI
 * merges its roster by that key and re-emits it, so the array's order is the
 * order agents were first SEEN, which under `parallel()` is a race.
 */
function AgentRoster({
  agents,
  memoryKey,
}: {
  agents: readonly WorkflowAgentRow[];
  memoryKey: string;
}): React.JSX.Element {
  const ordered = [...agents].sort((a, b) => a.index - b.index);
  const steps: { phase: string | null; agents: WorkflowAgentRow[] }[] = [];
  for (const agent of ordered) {
    const last = steps[steps.length - 1];
    if (last !== undefined && last.phase === agent.phase) {
      last.agents.push(agent);
    } else {
      steps.push({ phase: agent.phase, agents: [agent] });
    }
  }
  return (
    <ul className="m-0 flex list-none flex-col p-0">
      {steps.map((step) => {
        const first = step.agents[0]?.index ?? 0;
        return (
          <StepRow
            key={`step-${first}`}
            phase={step.phase}
            agents={step.agents}
            memoryKey={`${memoryKey}:step-${first}`}
          />
        );
      })}
    </ul>
  );
}

/** A step's mark: the working spinner, the completed check, the failed cross, or an empty circle for a step not begun. */
function StepMark({ status }: { status: BlockStatus }): React.JSX.Element {
  if (status === 'running') {
    return <StateGlyph state="working" />;
  }
  if (status === 'error') {
    return <StateGlyph state="failed" />;
  }
  if (status === 'done') {
    return <StateGlyph state="completed" />;
  }
  return (
    <Circle aria-hidden="true" className="size-[12px] shrink-0 text-hint" />
  );
}

/**
 * What to CALL a workflow: its script's `meta.name`, else its description, else
 * the category — named once so the card, the chip and the panel row cannot
 * disagree about which workflow the reader is looking at.
 */
export function workflowHeading(entry: WorkflowEntry): string {
  return entry.workflow.name ?? entry.workflow.title ?? 'Dynamic workflow';
}

/**
 * A clock that counts real seconds, for a workflow that is still out.
 *
 * Its OWN component so the once-a-second re-render is scoped to a running
 * workflow's header: a settled card renders none of this and re-renders never.
 * Counted from the launching tool call rather than from the CLI's own
 * `duration_ms`, which is a figure on the last roster the workflow sent — a
 * number that freezes between announcements, and the row this replaced had a
 * clock that did not.
 */
function ElapsedSince({ since }: { since: number }): React.JSX.Element {
  return <>{formatElapsed(useSecondNow(true) - since)}</>;
}

/**
 * The headline the card exists for: how many agents ran, and what they spent.
 *
 * Drawn on the HEADER, where it is legible with the card still shut. That is
 * the whole complaint this feature answers — a workflow was `running Workflow ·
 * 20m 34s` and nothing else, for what is routinely the most expensive tool call
 * in a conversation.
 *
 * The running count is named only WHILE some are running: `28 agents` on a
 * finished workflow is the fact; `28 agents · 0 running` is the same fact plus
 * a zero nobody asked for. Exported as parts rather than as a component because
 * the shelf chip and the panel row print the same reading in two other shapes,
 * and three spellings of "how many agents" is how they come to disagree.
 */
export function workflowFactsParts(
  entry: WorkflowEntry,
  {
    /**
     * Say how many are still out. Dropped in the side panel, where the row is
     * a quarter of the width of the transcript's card: the spinner beside the
     * name already says the fleet is working, and a name truncated to `sh…` to
     * make room for `4 running` names nothing at all — which is what the panel
     * did before this option existed.
     *
     * Never dropped for FAILURES below, which have no mark of their own while
     * the workflow is still running and are the one thing a reader is scanning
     * this list for.
     */
    withRunning = true,
  }: { withRunning?: boolean } = {},
): string[] {
  const tally = workflowTally(entry.workflow.agents);
  const { tokens, toolUses } = entry.workflow;
  return [
    ...(tally.total === 0
      ? []
      : [`${tally.total} agent${tally.total === 1 ? '' : 's'}`]),
    ...(tally.running === 0 || !withRunning
      ? []
      : [`${tally.running} running`]),
    ...(tally.failed === 0 ? [] : [`${tally.failed} failed`]),
    ...(tokens === null || tokens === 0
      ? []
      : [`${formatTokens(tokens)} tokens`]),
    ...(toolUses === null || toolUses === 0
      ? []
      : [`${toolUses} tool${toolUses === 1 ? '' : 's'}`]),
  ];
}

/**
 * One dynamic workflow, drawn as the card that replaces its tool row.
 *
 * Collapsible and closed to start, on the sub-agent block's rule: it is an
 * aside the reader opens deliberately, and the header alone answers the two
 * questions they came with — how many agents, and how much did it cost.
 */
export const WorkflowCard = memo(function WorkflowCard({
  entry,
}: {
  entry: WorkflowEntry;
}): React.JSX.Element {
  const runSettledAt = useContext(RunSettledContext);
  const status = workflowShellStatus(entry, runSettledAt);
  const { title, activity, agents } = entry.workflow;
  const heading = workflowHeading(entry);
  const launchedAt = Date.parse(entry.createdAt);
  // Non-null only while the workflow is out — which is what scopes the clock's
  // once-a-second re-render to the one card that needs it.
  const since =
    status === 'running' && Number.isFinite(launchedAt) ? launchedAt : null;
  const facts = workflowFactsParts(entry);
  const tally = workflowTally(agents ?? []);
  const memoryKey = `workflow:${entry.id}`;
  return (
    <WorkFoldCard
      data-slot="workflow-card"
      data-workflow={entry.id}
      className={REVEALABLE_CARD_CLASS}
      icon={<Waypoints aria-hidden="true" />}
      title={
        heading === 'Dynamic workflow' ? 'Workflow' : `Workflow · ${heading}`
      }
      meta={
        tally.total === 0
          ? null
          : `${tally.total} agent${tally.total === 1 ? '' : 's'}`
      }
      state={
        status === 'running' ? (
          since === null ? null : (
            <span
              data-slot="workflow-facts"
              className="text-[12px] text-hint tabular-nums">
              <ElapsedSince since={since} />
            </span>
          )
        ) : (
          <BlockStateMark status={status} />
        )
      }
      toggleTitle={facts.join(' · ') || undefined}
      toggleLabel={`Show what the workflow ${heading} ran`}
      memoryKey={memoryKey}
      defaultOpen={false}>
      <div className="flex flex-col gap-[8px] px-[12px] pb-[12px]">
        {title !== null && title !== heading ? (
          <p className="m-0 text-[12px] text-muted-foreground">{title}</p>
        ) : null}
        {status === 'running' && activity !== null ? (
          <p className="m-0 text-[12px] text-muted-foreground italic">
            {activity}
          </p>
        ) : null}
        {agents === null || agents.length === 0 ? null : (
          <AgentRoster agents={agents} memoryKey={memoryKey} />
        )}
        {entry.script === null ? null : (
          <BlockRequest
            label="Script"
            memoryKey={`workflow:${entry.id}:script`}
            text={`\`\`\`js\n${entry.script}\n\`\`\``}
          />
        )}
        {entry.result === null || !entry.resultIsOwn ? null : (
          <BlockResult
            label="Result"
            text={entry.result}
            status={status}
            memoryKey={`workflow:${entry.id}:result`}
          />
        )}
      </div>
    </WorkFoldCard>
  );
});

/**
 * The mark a compact workflow row leads with — a spinner while the fleet is
 * out, the app's own status glyph once it is not.
 *
 * Shared by the chip and the panel row rather than written twice: they are the
 * same statement about the same workflow, seen from two places on one screen.
 */
function WorkflowMark({ status }: { status: BlockStatus }): React.JSX.Element {
  return status === 'running' ? (
    <Spinner className="size-3.5 shrink-0" />
  ) : (
    <BlockStatusIcon status={status} className="size-3.5 shrink-0" />
  );
}

/**
 * The workflow that is running RIGHT NOW, as a shelf chip above the composer.
 *
 * A press takes the reader to its card in the transcript rather than opening
 * anything here: the card is where the roster, the script and the result
 * already live, and a second surface repeating half of them is how two readings
 * of one workflow come to disagree.
 *
 * The NAME truncates and the figures do not, which is the shelf's own rule —
 * the numbers are what the chip is for, and a `5 agents · 73k tokens` clipped to
 * `5 agen…` says nothing at all.
 */
export function WorkflowChip({
  entry,
  onReveal,
  folded = false,
}: {
  entry: WorkflowEntry;
  onReveal: (workflowId: string) => void;
  /** The folded shelf leaves it to the "All N" chip beside it. */
  folded?: boolean;
}): React.JSX.Element {
  const runSettledAt = useContext(RunSettledContext);
  const status = workflowShellStatus(entry, runSettledAt);
  const heading = workflowHeading(entry);
  const facts = workflowFactsParts(entry).join(' · ');
  return (
    <button
      type="button"
      data-slot="workflow-chip"
      data-shelf-stand-in={folded ? 'all-workflows' : undefined}
      data-workflow={entry.id}
      title={facts === '' ? heading : `${heading} · ${facts}`}
      aria-label={`Show the workflow ${heading} in the transcript`}
      onClick={() => onReveal(entry.id)}
      className={cn(
        SHELF_COUNTER_CLASS,
        'max-w-96',
        folded && SHELF_WIDE_ONLY_CLASS,
      )}>
      <span className={cn('contents', SHELF_WIDE_ONLY_CLASS)}>
        <WorkflowMark status={status} />
      </span>
      {/* Folded, the mark's spinner would read as a busy button. */}
      <WorkflowIcon
        aria-hidden="true"
        data-slot="workflow-glyph"
        className={cn('size-3.5 shrink-0', SHELF_COMPACT_ONLY_CLASS)}
      />
      <span className={cn('min-w-0 truncate font-medium', SHELF_LABEL_CLASS)}>
        {heading}
      </span>
      {facts === '' ? null : (
        <span
          className={cn(
            'shrink-0 text-muted-foreground tabular-nums',
            SHELF_LABEL_CLASS,
          )}>
          {facts}
        </span>
      )}
    </button>
  );
}

/**
 * One workflow in the side panel's list — the same statement as the chip, in
 * the shape the panel's other rows take.
 *
 * `PanelActionRow` rather than `PanelLinkRow`: the press goes to a card in this
 * window, and the outward-link glyph is a promise about where a press lands.
 */
export function WorkflowPanelRow({
  entry,
  onReveal,
}: {
  entry: WorkflowEntry;
  onReveal: (workflowId: string) => void;
}): React.JSX.Element {
  const runSettledAt = useContext(RunSettledContext);
  const status = workflowShellStatus(entry, runSettledAt);
  const heading = workflowHeading(entry);
  const facts = workflowFactsParts(entry, { withRunning: false }).join(' · ');
  return (
    <PanelActionRow
      onClick={() => onReveal(entry.id)}
      title={heading}
      tooltip={facts === '' ? heading : `${heading} · ${facts}`}
      icon={<WorkflowMark status={status} />}
      meta={facts === '' ? undefined : facts}
    />
  );
}
