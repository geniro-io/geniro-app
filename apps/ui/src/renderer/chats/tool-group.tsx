import { createContext, memo, useContext } from 'react';

import { FoldChevron } from '../components/ui/fold-chevron';
import { Spinner } from '../components/ui/spinner';
import { PHONE_TOUCH_ROW_CLASS } from '../components/ui/touch-reach';
import { cn } from '../components/ui/utils';
import { type BlockStatus } from './block-shell';
import { browserToolEntryOf, BrowserToolRow } from './browser-tool-row';
import { FILE_CHANGE_PREVIEW_ROWS } from './diff-view';
import { jumpAnchorProps } from './jump-target';
import { RunSettledContext, useTurnOver } from './live-row';
import { PathText } from './path-text';
import { NestedThreadContext } from './subagent-context';
import { useThreadOverride } from './thread-ui-memory';
import { ToolBodyView } from './tool-body-view';
import { ToolCallIcon, toolRowAccent } from './tool-icon';
import { liftedToolElementOf, ToolPairElementView } from './tool-pair-element';
import {
  formatToolName,
  summaryIsFilePath,
  titleNamesPath,
  titleSays,
  type ToolBody,
  toolInputBody,
  toolLocationsBody,
  toolResultBody,
} from './tool-render';
import {
  isNotSent,
  showsFileChange,
  toolCallSummary,
  type ToolGroupEntry,
  toolGroupSummary,
  type ToolPair,
  toolPairStatus,
} from './transcript-groups';
import { payloadString } from './transcript-item';
import type { TranscriptNodeMeta } from './transcript-payload';
import { JUMP_MARK_CLASS, TranscriptRow } from './transcript-row';
import { JumpMarkContext } from './use-transcript-jump';
import {
  isLiftedPair,
  toolSegments,
  type WorkRun,
  workRunFoldKey,
  workRunPairs,
  type WorkStep,
} from './work-runs';

/**
 * Whether a turn's intermediate steps start FOLDED, whatever the app would
 * otherwise judge worth opening (`Settings.collapseToolSteps`).
 *
 * A context and not a prop: the rows sit several layers below the transcript
 * (turn block → group → row), all of them memoized, and threading a preference
 * through every one of them would re-render each on a change none of them is
 * about. Defaults false, so a row rendered outside a provider — a test, a
 * sub-agent detail panel — behaves exactly as before.
 */
export const CollapseToolStepsContext = createContext(false);

/**
 * One expandable tool invocation inside a group — geniro web's `ToolBlock`
 * shape: a bordered pill carrying a status glyph and the tool's own name in
 * mono, over the input and result it expands into.
 *
 * The one deliberate departure from the reference is the disclosure. Geniro
 * web opens a tool's details in a popover; here the row expands INLINE, which
 * is what lets a diff and a block of command output be read at full width
 * instead of inside a tooltip-sized surface — and the chevron is the affordance
 * that says so.
 */
/**
 * Lines added and removed going from `oldText` to `newText`, counted by line
 * content: a line that survives the edit is neither, whatever its place. An
 * approximation of a diff's own count, and the one this row can state without
 * the file.
 */
function lineChanges(
  oldText: string | null,
  newText: string,
): { added: number; removed: number } {
  const before = new Map<string, number>();
  // A new file has no line to remove, not one empty line.
  for (const line of oldText ? oldText.split('\n') : []) {
    before.set(line, (before.get(line) ?? 0) + 1);
  }
  let added = 0;
  for (const line of newText.split('\n')) {
    const left = before.get(line) ?? 0;
    if (left > 0) {
      before.set(line, left - 1);
    } else {
      added += 1;
    }
  }
  const removed = [...before.values()].reduce((sum, count) => sum + count, 0);
  return { added, removed };
}

// An ACP agent names a call by a whole title, path and all.
const TOOL_NAME_CLASS = 'min-w-0 truncate';
const SHARED_NAME_CLASS = 'max-w-[70%] max-sm:shrink-0';

// A path row takes the whole path: shortened first, it would be cut twice.
function ToolName({ name }: { name: string }): React.JSX.Element {
  return titleNamesPath(name) ? (
    <PathText text={name} />
  ) : (
    <>{formatToolName(name)}</>
  );
}

/** A tool row's result, as far as the call itself states it; null when it does not. */
type ToolRowResult =
  | { kind: 'failed' }
  | { kind: 'notSent' }
  | { kind: 'refused' }
  | { kind: 'changed'; added: number; removed: number };

function toolRowResultOf(
  pair: ToolPair,
  status: BlockStatus,
  change: ToolBody | null,
): ToolRowResult | null {
  if (isNotSent(pair)) {
    return { kind: 'notSent' };
  }
  if (pair.heldBack === 'refused') {
    return { kind: 'refused' };
  }
  if (status === 'error') {
    return { kind: 'failed' };
  }
  if (status !== 'done' || change?.kind !== 'diff') {
    return null;
  }
  return { kind: 'changed', ...lineChanges(change.oldText, change.newText) };
}

/** One row of a group: a call, or the same call made again and again in a row (a polling loop). */
export interface ToolRowRun {
  first: ToolPair;
  last: ToolPair;
  count: number;
}

/**
 * The group's calls, with each stretch of the very same call — same tool, same
 * input, same answer — made one after another folded into one run: a script
 * that polls a process ten times reads as one row made ten times, not ten rows.
 * A call whose answer differs, failed or has not come back yet keeps a row of
 * its own, so folding never hides what any one of them said.
 */
export function toolRowRuns(pairs: readonly ToolPair[]): ToolRowRun[] {
  const runs: ToolRowRun[] = [];
  for (const pair of pairs) {
    const previous = runs.at(-1);
    if (previous !== undefined && sameCall(previous.last, pair)) {
      previous.last = pair;
      previous.count += 1;
    } else {
      runs.push({ first: pair, last: pair, count: 1 });
    }
  }
  return runs;
}

function sameCall(a: ToolPair, b: ToolPair): boolean {
  const left = a.call.payload as { name?: unknown; input?: unknown } | null;
  const right = b.call.payload as { name?: unknown; input?: unknown } | null;
  return (
    typeof left?.name === 'string' &&
    left.name === right?.name &&
    left.input !== undefined &&
    JSON.stringify(actionOf(left.input)) ===
      JSON.stringify(actionOf(right.input)) &&
    a.result !== null &&
    b.result !== null &&
    JSON.stringify(answerOf(a.result.payload)) ===
      JSON.stringify(answerOf(b.result.payload))
  );
}

function answerOf(payload: unknown): unknown {
  const answer = payload as { result?: unknown; isError?: unknown } | null;
  return [answer?.result ?? null, answer?.isError === true];
}

/** A call's input without the agent's note on why it makes it, which the row does not show. */
function actionOf(input: unknown): unknown {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return input;
  }
  const { description: _note, ...action } = input as Record<string, unknown>;
  return action;
}

function ToolRow({
  pair,
  settled,
  foldKey = pair.call.id,
  repeats = 1,
}: {
  pair: ToolPair;
  settled: boolean;
  foldKey?: string;
  repeats?: number;
}): React.JSX.Element {
  // DERIVED from the call, with the user's own press layered over it — never
  // seeded into `useState`, which only reads its argument at mount. A row is
  // mounted the moment the CALL streams in and its diff can arrive later (on
  // the result, for an ACP agent), so a seeded row would stay shut on exactly
  // the edits this exists to show. Same shape as `TaskListCard`'s `latest`.
  // Remembered per thread, keyed by the call, so leaving the conversation and
  // coming back finds the row the way the reader left it.
  const [override, setOverride] = useThreadOverride(`tool:${foldKey}`);
  // The user's own press outranks BOTH — the setting decides what a row starts
  // as, never what it can be.
  const collapseSteps = useContext(CollapseToolStepsContext);
  const open = override ?? (!collapseSteps && showsFileChange(pair));
  // Annotated `unknown` rather than inheriting the generated DTO's `any`: the
  // payload is untyped on the wire BY DESIGN (each item kind carries a different
  // shape), and every reader below is written to narrow it defensively. Without
  // the annotation, handing it to a prop is an unsafe-assignment lint error.
  const payload: unknown = pair.call.payload;
  const name = payloadString(payload, 'name') ?? 'tool';
  const summary = toolCallSummary(pair.call);
  const input = (payload as { input?: unknown } | null)?.input;
  const beside = titleSays(name, summary) ? '' : summary;
  const besidePath = summaryIsFilePath(input, beside);
  // Falls back to the files the call NAMED: an ACP agent discloses no
  // arguments, so the row would otherwise render empty.
  const body = toolInputBody(name, input) ?? toolLocationsBody(payload);
  const result = pair.result
    ? ((pair.result.payload as { result?: unknown } | null)?.result ?? null)
    : null;
  // The CALL's input decides how its result reads (a file's contents have no
  // hint of their own language; command output must not be painted as shell).
  //
  // The RAW result, not its text: a diff the agent reported cannot be recognised
  // once it has been stringified, and pre-stringifying here is exactly why an
  // edit's diff used to render as a wall of escaped JSON.
  const resultBody = toolResultBody(input, result);
  const status = toolPairStatus(pair, settled);
  const mark = useContext(JumpMarkContext);
  const key = `tool:${pair.call.id}`;
  const change =
    body?.kind === 'diff'
      ? body
      : resultBody.kind === 'diff'
        ? resultBody
        : null;
  const outcome = toolRowResultOf(pair, status, change);
  return (
    // A place a jump can land — for the call, and for its result, which is
    // drawn once the row is open (`jump-folds.ts` opens it).
    <TranscriptRow
      className={cn(mark?.key === key && JUMP_MARK_CLASS)}
      {...jumpAnchorProps('row', pair.call.seq, key, pair.result?.seq ?? null)}>
      <button
        type="button"
        aria-expanded={open}
        // The group HEADER is an `aria-expanded` button too, so a spec asking
        // about ROWS needs a mark of its own — the same reason the header's
        // operation strip carries one.
        data-slot="tool-row"
        onClick={() => setOverride(!open)}
        className={cn(
          'flex min-h-[26px] w-full items-center gap-2 pl-2 text-left text-[12.5px] text-muted-foreground transition-colors focus-outline-inset hover:text-foreground',
          toolRowAccent(payload, status === 'error'),
        )}>
        <FoldChevron open={open} className="size-3" />
        <ToolCallIcon payload={payload} status={status} className="size-3.5" />
        <span
          data-slot="tool-row-name"
          title={name}
          className={cn(
            TOOL_NAME_CLASS,
            beside !== '' && SHARED_NAME_CLASS,
            status === 'error'
              ? 'font-medium text-destructive'
              : 'text-muted-foreground',
          )}>
          <ToolName name={name} />
        </span>
        <span
          data-slot="tool-row-summary"
          className="min-w-0 truncate font-mono text-[12px] text-foreground">
          {besidePath ? <PathText text={beside} /> : beside}
        </span>
        {repeats > 1 ? (
          <span
            data-slot="tool-row-repeats"
            title={`The same call, made ${repeats} times in a row`}
            className="shrink-0 font-mono text-[12px] text-hint tabular-nums">
            ×{repeats}
          </span>
        ) : null}
        {outcome === null ? null : outcome.kind === 'notSent' ||
          outcome.kind === 'refused' ? (
          <span
            data-slot="tool-row-result"
            className="ml-auto shrink-0 pl-2 text-muted-foreground">
            {outcome.kind === 'refused' ? 'not allowed' : 'not sent'}
          </span>
        ) : outcome.kind === 'failed' ? (
          <span
            data-slot="tool-row-result"
            className="ml-auto shrink-0 pl-2 text-destructive">
            failed
          </span>
        ) : (
          <span
            data-slot="tool-row-result"
            className="ml-auto shrink-0 pl-2 font-mono text-[12px] tabular-nums">
            <span className="text-success">+{outcome.added}</span>{' '}
            <span className="text-destructive">−{outcome.removed}</span>
          </span>
        )}
      </button>
      {open ? (
        <div className="flex flex-col gap-1.5 py-1 pl-6 pr-1.5">
          {body === null ? null : <ToolBodyView body={body} />}
          {pair.result !== null ? (
            <div className="flex flex-col gap-0.5">
              <span className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                result
              </span>
              <ToolBodyView body={resultBody} />
            </div>
          ) : null}
        </div>
      ) : null}
    </TranscriptRow>
  );
}

/**
 * ONE file change, drawn as part of the conversation rather than as a control.
 *
 * REPORTED against the first cut of the lift-out, which reused {@link ToolRow}:
 * "это не красиво… он не должен коллапсироваться в этом случае. В принципе,
 * вообще не должна быть такая возможность, и оно должно выглядеть ближе к
 * обычному сообщению". Three things follow from that, and they are one idea:
 *
 * - **No fold, and no control to fold with.** The row is here BECAUSE it was
 *   lifted out of its group to be read; a chevron offering to hide it again is
 *   an affordance for undoing the whole point. Not merely open-by-default —
 *   there is no button at all, so there is nothing to press.
 * - **No pill.** `ToolRow`'s bordered, filled header reads as a control, which
 *   is right inside a group of ten of them and wrong for a lone block in the
 *   flow. What is left is a caption: the operation's glyph, the tool's name and
 *   the path.
 * - **The path is said ONCE.** The diff carries its own caption, so the header
 *   and the body were printing the same path a line apart; the body's is
 *   dropped and the header keeps it, where it reads as the block's title.
 *
 * The RESULT is shown only when the change FAILED. For a write that worked it
 * is `File created successfully at: <the path above>` — a second copy of what
 * the header says, in a grey box as tall as the diff — while a failure is the
 * one thing about the change a diff cannot show.
 */
function FileChangeBlock({
  pair,
  settled,
}: {
  pair: ToolPair;
  settled: boolean;
}): React.JSX.Element {
  const payload: unknown = pair.call.payload;
  const name = payloadString(payload, 'name') ?? 'tool';
  const input = (payload as { input?: unknown } | null)?.input;
  // Falls back to the files the call NAMED: an ACP agent discloses no
  // arguments, so the row would otherwise render empty.
  const body = toolInputBody(name, input) ?? toolLocationsBody(payload);
  const result = pair.result
    ? ((pair.result.payload as { result?: unknown } | null)?.result ?? null)
    : null;
  const resultBody = toolResultBody(input, result);
  const status = toolPairStatus(pair, settled);
  // Whichever END of the call disclosed the change — claude puts it in the
  // arguments, an ACP agent returns it on the result. `showsFileChange` accepts
  // either, so the block has to render either.
  const change =
    body?.kind === 'diff'
      ? body
      : resultBody.kind === 'diff'
        ? resultBody
        : null;
  // The diff's own caption is the path it is about; `toolCallSummary` is the
  // fallback for the edit that renders as something other than a diff.
  const pathTitle = change?.caption ?? toolCallSummary(pair.call);
  const beside = titleSays(name, pathTitle) ? '' : pathTitle;
  const outcome = toolRowResultOf(pair, status, change);
  return (
    <div className="flex w-full flex-col gap-1.5 text-sm">
      <span className="flex items-center gap-2 text-xs text-muted-foreground">
        <ToolCallIcon payload={payload} status={status} className="size-3.5" />
        <span
          data-slot="tool-row-name"
          title={name}
          className={cn(
            TOOL_NAME_CLASS,
            beside !== '' && SHARED_NAME_CLASS,
            'font-mono',
            status === 'error' ? 'font-semibold text-destructive' : undefined,
          )}>
          <ToolName name={name} />
        </span>
        <span
          className="min-w-0 flex-1 truncate font-mono"
          title={beside === '' ? undefined : beside}>
          <PathText text={beside} />
        </span>
        {outcome?.kind === 'changed' ? (
          <span
            data-slot="tool-row-result"
            className="shrink-0 font-mono tabular-nums">
            <span className="text-success">+{outcome.added}</span>{' '}
            <span className="text-destructive">−{outcome.removed}</span>
          </span>
        ) : null}
      </span>
      {/* INDENTED under the caption, so the diff reads as this block's
          content rather than as a sibling of it — "все еще саб-левел в этом
          сообщении, то есть оно должно быть немного сдвинуто вправо". Losing
          the pill took the last thing that tied the two together, and flush
          left they became two unrelated bands in the flow.

          `pl-6` is the value the grouped row's body already uses, so a change
          sits at the same depth whether it was lifted out or is being read
          inside its group. */}
      <div data-slot="file-change-body" className="flex flex-col gap-1.5 pl-6">
        {change !== null ? (
          <ToolBodyView
            body={{ ...change, caption: null }}
            rowLimit={FILE_CHANGE_PREVIEW_ROWS}
          />
        ) : body !== null ? (
          // An edit this app classifies as one but nothing renders as a diff —
          // `MultiEdit`, whose arguments are a list. Its arguments are still
          // worth reading, and `showsFileChange` already refuses a call with no
          // body at all, so this never renders an empty block.
          <ToolBodyView body={body} />
        ) : null}
        {status === 'error' ? (
          <div className="flex flex-col gap-0.5">
            <span className="text-[11px] font-medium uppercase tracking-wide text-destructive">
              failed
            </span>
            <ToolBodyView body={resultBody} />
          </div>
        ) : null}
      </div>
    </div>
  );
}

/** Lines the successful file changes among `pairs` added and removed, or null when none did. */
function changeTotalsOf(
  pairs: readonly ToolPair[],
): { added: number; removed: number } | null {
  let added = 0;
  let removed = 0;
  let changed = false;
  for (const pair of pairs) {
    if (toolPairStatus(pair, true) !== 'done') {
      continue;
    }
    const payload: unknown = pair.call.payload;
    const input = (payload as { input?: unknown } | null)?.input;
    const body = toolInputBody(payloadString(payload, 'name') ?? 'tool', input);
    const answer =
      (pair.result?.payload as { result?: unknown } | null | undefined)
        ?.result ?? null;
    const resultBody = toolResultBody(input, answer);
    const change =
      body?.kind === 'diff'
        ? body
        : resultBody.kind === 'diff'
          ? resultBody
          : null;
    if (change === null) {
      continue;
    }
    const lines = lineChanges(change.oldText, change.newText);
    added += lines.added;
    removed += lines.removed;
    changed = true;
  }
  return changed ? { added, removed } : null;
}

/** The one line a stretch of work folds to: what was done, and the lines it changed. */
function WorkLineHeader({
  open,
  onToggle,
  pairs,
  running,
  helper = false,
}: {
  open: boolean;
  onToggle: () => void;
  pairs: readonly ToolPair[];
  running: boolean;
  /** Says the work is a helper's, where no enclosure names it. */
  helper?: boolean;
}): React.JSX.Element {
  const totals = changeTotalsOf(pairs);
  const summary = toolGroupSummary(pairs);
  return (
    <button
      type="button"
      data-slot="work-line"
      aria-expanded={open}
      onClick={onToggle}
      className={cn(
        'flex w-full min-w-0 items-center gap-[7px] text-left text-[12.5px] text-muted-foreground transition-colors focus-outline-inset hover:text-foreground max-sm:text-[13px]',
        PHONE_TOUCH_ROW_CLASS,
      )}>
      <FoldChevron open={open} className="size-3.5" />
      {helper ? (
        <span className="shrink-0 text-muted-foreground/70">sub-agent</span>
      ) : null}
      <span data-slot="work-line-summary" title={summary} className="truncate">
        {summary}
      </span>
      {totals === null ? null : (
        <span
          data-slot="work-line-changes"
          className="shrink-0 font-mono text-[12px] tabular-nums max-sm:text-[13px]">
          <span className="text-success">+{totals.added}</span>{' '}
          <span className="text-destructive">−{totals.removed}</span>
        </span>
      )}
      {running ? <Spinner /> : null}
    </button>
  );
}

/**
 * A collapsed run of tool calls — geniro web's WorkingBlock: a bare
 * summary header ("Used N tools · edited M files…", chevron, a spinner
 * while a call is still in flight), with the per-invocation rows behind
 * it; each row expands again to the full input (a red/green diff for
 * Edit/Write) and the tool's result.
 */
const GroupedTools = memo(function GroupedTools({
  group,
}: {
  group: ToolGroupEntry;
}): React.JSX.Element {
  // Both folds have to give way together, or neither shows anything: opening
  // the edit ROW behind a shut group leaves the diff exactly as invisible as
  // before. So a group holding a file change opens itself, and its other calls
  // — the reads and commands that led to it — come along as the one-line rows
  // they already were, which is what the CLI prints too.
  const [override, setOverride] = useThreadOverride(`tools:${group.id}`);
  const collapseSteps = useContext(CollapseToolStepsContext);
  const open =
    override ?? (!collapseSteps && group.pairs.some(showsFileChange));
  // Only the FACT here, not the moment: a tool call is a single round trip, so
  // "has it spoken since the run stopped" is the same question as "did it
  // return", which `pair.result` already answers. The sub-agent block is where
  // the distinction earns its keep — see {@link RunSettledContext}.
  const settled = useTurnOver(group.closed);
  const nested = useContext(NestedThreadContext);
  const running = !settled && group.pairs.some((pair) => pair.result === null);
  // ONE file change, lifted out of the run around it — so there is no run left
  // to summarise. A header here would read `Used 1 tool · edited 1 file` over a
  // row already saying `Edit  src/foo.ts`, and put a second chevron in front of
  // a diff the split exists to bring forward.
  if (group.standalone) {
    return (
      <div
        data-role="tool-group"
        data-standalone="true"
        className="flex w-full flex-col gap-1.5 text-sm text-muted-foreground">
        {group.pairs.map((pair) => (
          <FileChangeBlock key={pair.call.id} pair={pair} settled={settled} />
        ))}
      </div>
    );
  }
  return (
    <div
      data-role="tool-group"
      className="flex w-full flex-col gap-1.5 text-sm">
      {/* A helper's work says so, or rows nobody in the conversation asked for
          have nothing on screen saying where they came from; inside a helper's
          enclosure the header already names it. */}
      <WorkLineHeader
        open={open}
        onToggle={() => setOverride(!open)}
        pairs={group.pairs}
        running={running}
        helper={group.parentToolUseId !== null && !nested}
      />
      {open ? (
        <div className="ml-[21px] flex flex-col gap-px text-muted-foreground">
          {toolRowRuns(group.pairs).map(({ first, last, count }) => {
            const browser =
              count === 1 && !isNotSent(last) ? browserToolEntryOf(last) : null;
            const pair = last;
            return browser === null ? (
              <ToolRow
                key={first.call.id}
                pair={pair}
                settled={settled}
                foldKey={first.call.id}
                repeats={count}
              />
            ) : (
              <BrowserToolRow
                key={pair.call.id}
                entry={browser}
                status={toolPairStatus(pair, settled)}
              />
            );
          })}
        </div>
      ) : null}
    </div>
  );
});

/** Agent communication stays visible between the ordinary, foldable steps. */
export const ToolGroup = memo(function ToolGroup({
  group,
  nodes,
}: {
  group: ToolGroupEntry;
  nodes?: ReadonlyMap<string, TranscriptNodeMeta>;
}): React.JSX.Element {
  const settled = useTurnOver(group.closed);
  if (!group.pairs.some(isLiftedPair)) {
    return <GroupedTools group={group} />;
  }
  return (
    <div className="flex min-w-0 flex-col gap-3">
      {toolSegments(group).map((segment) => {
        const [pair] = segment.pairs;
        const element = isLiftedPair(pair!) ? liftedToolElementOf(pair!) : null;
        return element === null ? (
          <GroupedTools key={segment.id} group={segment} />
        ) : (
          <ToolPairElementView
            key={pair!.call.id}
            pair={pair!}
            element={element}
            status={toolPairStatus(pair!, settled)}
            nodes={nodes}
          />
        );
      })}
    </div>
  );
});

/**
 * A stretch of work as one line over everything the turn did there. A change to
 * a file opens it, unless every step is asked to start folded.
 */
export function WorkRunLine({
  run,
  renderStep,
}: {
  run: WorkRun;
  renderStep: (step: WorkStep) => React.ReactNode;
}): React.JSX.Element {
  const [override, setOverride] = useThreadOverride(workRunFoldKey(run));
  // Before the stretch grew, its first group was this line.
  const [firstGroup] = useThreadOverride(`tools:${run.id}`);
  const collapseSteps = useContext(CollapseToolStepsContext);
  const runSettled = useContext(RunSettledContext) !== null;
  const pairs = workRunPairs(run);
  const open =
    override ??
    (firstGroup === true || (!collapseSteps && pairs.some(showsFileChange)));
  const running =
    !runSettled &&
    run.steps.some(
      (step) =>
        step.type === 'tools' &&
        !step.closed &&
        step.pairs.some((pair) => pair.result === null),
    );
  return (
    <div data-role="work-run" className="flex w-full min-w-0 flex-col gap-2.5">
      <WorkLineHeader
        open={open}
        onToggle={() => setOverride(!open)}
        pairs={pairs}
        running={running}
      />
      {open ? (
        <div
          data-slot="work-run-steps"
          className="ml-[21px] flex min-w-0 flex-col gap-2.5 max-sm:ml-[13px]">
          {run.steps.map(renderStep)}
        </div>
      ) : null}
    </div>
  );
}
