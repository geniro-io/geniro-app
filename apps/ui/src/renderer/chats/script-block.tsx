import {
  BookOpen,
  Braces,
  FileCode2,
  FilePlus2,
  GitPullRequest,
  KanbanSquare,
  type LucideIcon,
  MessageSquare,
  Pencil,
  ScrollText,
  Send,
  Trash2,
} from 'lucide-react';
import { Fragment, useContext } from 'react';

import { CopyableDetails, DetailsToggle } from '../components/error-details';
import { ShowAllButton } from '../components/show-all';
import { Button } from '../components/ui/button';
import { CodeBlock } from '../components/ui/code-block';
import { ROW_TEXT_PRESS_CLASS } from '../components/ui/row';
import { Spinner } from '../components/ui/spinner';
import { Tag } from '../components/ui/tag';
import { cn } from '../components/ui/utils';
import {
  BlockShell,
  SectionLabel,
  useWorkFold,
  WorkRow,
  WorkRows,
} from './block-shell';
import { ChatLink } from './browser/chat-link';
import { useTurnOver } from './live-row';
import {
  formatScriptDuration,
  maskSecrets,
  responsePreview,
  type ScriptActionKind,
  type ScriptCallSummary,
  type ScriptRef,
  type ScriptSummary,
  summarizeScript,
} from './script-describe';
import {
  callFailureReason,
  type ScriptCallState,
  type ScriptCallView,
  type ScriptFailure,
  type ScriptView,
  scriptViewOf,
  settledLine,
  waitingLine,
} from './script-payload';
import { TaskOpenContext, ThreadOpenContext } from './thread-title';
import { useThreadFlag } from './thread-ui-memory';
import { ToolBodyView } from './tool-body-view';
import { toolPairStatus } from './tool-group';
import {
  type ToolPairElement,
  toolPairElementOf,
  ToolPairElementView,
} from './tool-pair-element';
import { type ToolBody, toolInputBody } from './tool-render';
import { plural } from './tool-row-parts';
import {
  type CardEntry,
  isCardEntry,
  type ScriptCallLink,
  type ToolPair,
  type TranscriptEntry,
} from './transcript-groups';
import { TranscriptItem } from './transcript-item';
import { TranscriptJumpContext } from './transcript-jump-context';
import type { TranscriptNodeMeta } from './transcript-payload';

/**
 * The `execute` call as one card a person reads without the code: a title
 * saying what the script did (the agent's own line, else words read from its
 * calls), the objects it created or reached, how it ended, then each call as
 * a row. The script itself, its logs and its raw result sit folded below.
 */
export function ScriptBlock({
  pair,
  memoryKey,
  defaultOpen = false,
  closed = false,
  nodes,
  renderCard,
}: {
  pair: ToolPair;
  memoryKey?: string;
  defaultOpen?: boolean;
  /** A turn ended after the call was made. */
  closed?: boolean;
  nodes?: ReadonlyMap<string, TranscriptNodeMeta>;
  /** Draws a card a call's elements hold — `EntryCard`, which draws this block, passes itself. */
  renderCard?: (entry: CardEntry) => React.ReactNode;
}): React.JSX.Element {
  const view = scriptViewOf(pair, useTurnOver(closed));
  const rows = scriptRowsOf(view);
  const holdsElement = rows.some(
    (row) => row.kind === 'entries' || row.kind === 'element',
  );
  const [allShown, setAllShown] = useThreadFlag(
    memoryKey === undefined ? undefined : `${memoryKey}:all`,
    false,
  );
  const shownRows =
    allShown || rows.length <= SCRIPT_ROWS_SHOWN
      ? rows
      : rows.slice(0, SCRIPT_ROWS_SHOWN);
  const summary = summarizeScript(view);
  const issue = issueOf(view);
  const described = view.answer?.described ?? [];
  const parts = [
    countOf(view),
    view.durationMs === null ? null : formatScriptDuration(view.durationMs),
  ].filter((part): part is string => part !== null);
  const meta = parts.length === 0 ? undefined : parts.join(' · ');
  const hasOutcome =
    issue !== null || summary.refs.length > 0 || summary.note !== null;
  const outcome = hasOutcome ? (
    <ScriptOutcome
      summary={summary}
      issue={issue}
      view={view}
      memoryKey={memoryKey}
    />
  ) : undefined;
  const codeFold = useWorkFold({
    memoryKey: memoryKey === undefined ? undefined : `${memoryKey}:code`,
    collapsible: true,
    defaultOpen: false,
  });
  const outputFold = useWorkFold({
    memoryKey: memoryKey === undefined ? undefined : `${memoryKey}:output`,
    collapsible: true,
    defaultOpen: false,
  });
  const output = hasOutput(view);
  const codeShown = codeFold.open && view.code !== null;
  const outputShown = outputFold.open && output;
  return (
    <div data-slot="script-card" data-kind={summary.kind} className="min-w-0">
      <BlockShell
        eyebrow="Script"
        eyebrowIcon={KIND_ICON[summary.kind]}
        title={summary.title}
        meta={meta}
        status={view.status}
        statusTitle={issue?.text}
        summary={outcome}
        memoryKey={memoryKey}
        collapsible
        toggleLabel="Script"
        defaultOpen={defaultOpen || holdsElement}
        flushBody
        headerAction={
          <span className="flex items-center gap-[2px]">
            {view.code === null ? null : (
              <ScriptSectionToggle
                slot="script-code-toggle"
                label="Code"
                icon={<FileCode2 aria-hidden="true" />}
                pressed={codeFold.open}
                onToggle={codeFold.toggle}
              />
            )}
            {output ? (
              <ScriptSectionToggle
                slot="script-output-toggle"
                label="Logs and result"
                icon={<ScrollText aria-hidden="true" />}
                pressed={outputFold.open}
                onToggle={outputFold.toggle}
              />
            ) : null}
          </span>
        }
        attached={
          codeShown || outputShown ? (
            <div
              data-slot="script-sections"
              className="flex flex-col gap-[8px] border-t border-border px-[12px] pt-[8px] pb-[10px]">
              {codeShown ? (
                <div data-slot="script-code">
                  <CodeBlock
                    code={view.code ?? ''}
                    language="javascript"
                    header
                    languageLabel="javascript"
                  />
                </div>
              ) : null}
              {outputShown ? (
                <div
                  data-slot="script-output"
                  className="flex flex-col gap-[8px]">
                  <ScriptOutput view={view} />
                </div>
              ) : null}
            </div>
          ) : null
        }>
        <div data-slot="script-body" className="flex flex-col">
          {outcome === undefined ? null : (
            <div className="flex px-[12px] pt-[8px] pb-[4px] text-[12px] text-muted-foreground">
              {outcome}
            </div>
          )}
          {described.length === 0 ? null : (
            <div
              data-slot="script-described"
              title={described.join(', ')}
              className="min-w-0 truncate px-[12px] pt-[4px] pb-[4px] text-[12px] text-muted-foreground">
              {`Read descriptions: ${described.join(', ')}`}
            </div>
          )}
          {rows.length === 0 ? null : (
            <WorkRows>
              {shownRows.map((row, index) => (
                <ScriptRowView
                  key={row.call.key}
                  row={row}
                  told={summary.calls[index]}
                  settled={view.status !== 'running'}
                  nodes={nodes}
                  renderCard={renderCard}
                  memoryKey={
                    memoryKey === undefined
                      ? undefined
                      : `${memoryKey}:${row.call.key}`
                  }
                />
              ))}
            </WorkRows>
          )}
          <ShowAllButton
            total={rows.length}
            limit={SCRIPT_ROWS_SHOWN}
            expanded={allShown}
            onToggle={() => setAllShown(!allShown)}
            noun="calls"
            label={
              allShown
                ? undefined
                : `Show ${rows.length - SCRIPT_ROWS_SHOWN} more`
            }
            className="mx-[12px] mt-[4px] mb-[8px]"
          />
        </div>
      </BlockShell>
    </div>
  );
}

/** How many of a script's calls the open card shows before Show N more. */
const SCRIPT_ROWS_SHOWN = 8;

/** One call of a script, as the card draws it. */
type ScriptRow =
  | { kind: 'entries'; call: ScriptCallView; entries: TranscriptEntry[] }
  | {
      kind: 'element';
      call: ScriptCallView;
      pair: ToolPair;
      element: ToolPairElement;
    }
  | { kind: 'link'; call: ScriptCallView; link: ScriptCallLink }
  | { kind: 'plain'; call: ScriptCallView };

/**
 * Each call drawn as it would be outside a script: what Geniro drew for it,
 * else a line to the card it left in the flow, else the element its own pair
 * draws, else the plain call row. A call the user denied keeps its plain row.
 */
function scriptRowsOf(view: ScriptView): ScriptRow[] {
  return view.calls.map((call): ScriptRow => {
    const inner = call.pair;
    if (call.state === 'denied') {
      return { kind: 'plain', call };
    }
    if (inner.scriptElements !== undefined && inner.scriptElements.length > 0) {
      return { kind: 'entries', call, entries: inner.scriptElements };
    }
    if (inner.scriptLink !== undefined) {
      return { kind: 'link', call, link: inner.scriptLink };
    }
    // An element says what the call did, which nothing says of this one.
    if (call.state === 'unknown') {
      return { kind: 'plain', call };
    }
    const element = toolPairElementOf(inner);
    return element === null
      ? { kind: 'plain', call }
      : { kind: 'element', call, pair: inner, element };
  });
}

function ScriptRowView({
  row,
  told,
  settled,
  nodes,
  renderCard,
  memoryKey,
}: {
  row: ScriptRow;
  told: ScriptCallSummary | undefined;
  settled: boolean;
  nodes?: ReadonlyMap<string, TranscriptNodeMeta>;
  renderCard?: (entry: CardEntry) => React.ReactNode;
  memoryKey?: string;
}): React.JSX.Element {
  switch (row.kind) {
    case 'entries':
      return (
        <div
          data-slot="script-element"
          data-tool={row.call.tool}
          className="flex min-w-0 flex-col gap-[6px] px-[12px] py-[8px]">
          {row.entries.map((entry) =>
            isCardEntry(entry) ? (
              <Fragment key={entry.id}>{renderCard?.(entry) ?? null}</Fragment>
            ) : entry.type === 'item' ? (
              <TranscriptItem
                key={entry.item.id}
                item={entry.item}
                nodes={nodes}
              />
            ) : null,
          )}
        </div>
      );
    case 'element':
      return (
        <div
          data-slot="script-element"
          data-tool={row.call.tool}
          className="min-w-0 px-[12px] py-[8px]">
          <ToolPairElementView
            pair={row.pair}
            element={row.element}
            status={toolPairStatus(row.pair, settled)}
            nodes={nodes}
          />
        </div>
      );
    case 'link':
      return <ScriptLinkRow link={row.link} nodes={nodes} />;
    case 'plain':
      return (
        <ScriptCallRow call={row.call} told={told} memoryKey={memoryKey} />
      );
  }
}

/** A call whose card stays where it is drawn: one line that brings that card into view. */
function ScriptLinkRow({
  link,
  nodes,
}: {
  link: ScriptCallLink;
  nodes?: ReadonlyMap<string, TranscriptNodeMeta>;
}): React.JSX.Element {
  const jump = useContext(TranscriptJumpContext);
  const callee =
    link.calleeMemberId === null
      ? 'an agent'
      : (nodes?.get(link.calleeMemberId)?.name ?? link.calleeMemberId);
  const words =
    link.kind === 'question'
      ? 'Asked you a question'
      : link.kind === 'call'
        ? `Called ${callee} — open in Team activity`
        : 'Raised a card — open it';
  return (
    <WorkRow
      title={
        <button
          type="button"
          data-slot="script-link"
          disabled={jump === null}
          onClick={() => jump?.(link.seq)}
          className={cn(
            ROW_TEXT_PRESS_CLASS,
            '[font:inherit] text-foreground underline-offset-2 transition-colors is-hover:underline focus-outline disabled:no-underline',
          )}>
          {words}
        </button>
      }
    />
  );
}

const KIND_ICON: Record<ScriptActionKind, React.ReactNode> = {
  create: <FilePlus2 aria-hidden="true" />,
  send: <Send aria-hidden="true" />,
  read: <BookOpen aria-hidden="true" />,
  change: <Pencil aria-hidden="true" />,
  delete: <Trash2 aria-hidden="true" />,
  generic: <Braces aria-hidden="true" />,
};

/** What the script left behind, on one wrapping line: its refs, else what it read, and why it failed. */
function ScriptOutcome({
  summary,
  issue,
  view,
  memoryKey,
}: {
  summary: ScriptSummary;
  issue: ScriptIssue | null;
  view: ScriptView;
  memoryKey?: string;
}): React.JSX.Element {
  const [detailOpen, setDetailOpen] = useThreadFlag(
    memoryKey === undefined ? undefined : `${memoryKey}:issue`,
    false,
  );
  const detail = issue?.detail ?? null;
  return (
    <span
      data-slot="script-outcome"
      className="flex min-w-0 flex-wrap items-center gap-x-[6px] gap-y-[4px]">
      {summary.refs.map((ref) => (
        <ScriptRefLink key={ref.key} refTo={ref} />
      ))}
      {summary.refs.length === 0 && summary.note !== null ? (
        <span>{summary.note}</span>
      ) : null}
      {issue === null ? null : (
        <span
          data-slot="script-issue"
          data-state={view.status}
          className={cn(
            'min-w-0 break-words',
            view.status === 'error'
              ? 'text-destructive'
              : 'text-muted-foreground',
          )}>
          {issue.text}
          {detail === null ? null : (
            <>
              {' '}
              <DetailsToggle
                data-slot="script-issue-details"
                open={detailOpen}
                onClick={() => setDetailOpen((open) => !open)}
              />
            </>
          )}
        </span>
      )}
      {detail !== null && detailOpen ? (
        <div className="min-w-0 basis-full">
          <CopyableDetails
            text={detail}
            slot="script-issue-detail"
            textClassName="text-[12px]"
          />
        </div>
      ) : null}
    </span>
  );
}

const REF_ICON: Record<ScriptRef['kind'], LucideIcon> = {
  thread: MessageSquare,
  task: KanbanSquare,
  pr: GitPullRequest,
};

const REF_NOUN: Record<ScriptRef['kind'], string> = {
  thread: 'Thread',
  task: 'Board card',
  pr: 'Pull request',
};

const REF_TAG_CLASS = 'max-w-[240px] min-w-0 shrink gap-1 px-1.5 font-normal';

const REF_PRESS_CLASS =
  'inline-flex max-w-full min-w-0 rounded-sm text-left focus-outline [&>[data-slot=tag]]:transition-colors is-hover:[&>[data-slot=tag]]:bg-muted is-hover:[&>[data-slot=tag]]:text-foreground';

function RefTag({
  refTo,
  ...props
}: { refTo: ScriptRef } & React.ComponentProps<typeof Tag>): React.JSX.Element {
  const Icon = REF_ICON[refTo.kind];
  return (
    <Tag className={REF_TAG_CLASS} {...props}>
      <Icon aria-hidden="true" className="size-[12px] shrink-0" />
      <span className="truncate">{refTo.label}</span>
    </Tag>
  );
}

/** What the script created or reached, as the labels a thread's card wears: its kind's glyph and its name, a press away where this view can open it. */
function ScriptRefLink({ refTo }: { refTo: ScriptRef }): React.JSX.Element {
  const openThread = useContext(ThreadOpenContext);
  const openTask = useContext(TaskOpenContext);
  if (refTo.kind === 'pr') {
    return (
      <ChatLink
        data-slot="script-ref"
        data-ref-kind="pr"
        href={refTo.url}
        title={`${REF_NOUN.pr} ${refTo.label}`}
        className={REF_PRESS_CLASS}>
        <RefTag refTo={refTo} />
      </ChatLink>
    );
  }
  const open =
    refTo.kind === 'thread'
      ? openThread !== null && refTo.runId !== null
        ? () => openThread(refTo.runId as string)
        : null
      : openTask !== null && refTo.projectId !== null && refTo.taskId !== null
        ? () => openTask(refTo.projectId as string, refTo.taskId as string)
        : null;
  const name = `${REF_NOUN[refTo.kind]} ${refTo.label}`;
  return open === null ? (
    <RefTag
      refTo={refTo}
      data-slot="script-ref"
      data-ref-kind={refTo.kind}
      title={name}
    />
  ) : (
    <button
      type="button"
      data-slot="script-ref"
      data-ref-kind={refTo.kind}
      title={`Open ${name.charAt(0).toLowerCase()}${name.slice(1)}`}
      onClick={open}
      className={REF_PRESS_CLASS}>
      <RefTag refTo={refTo} />
    </button>
  );
}

const CALL_STATE_WORD: Record<ScriptCallState, string> = {
  running: 'running',
  done: 'done',
  failed: 'failed',
  denied: 'denied',
  unknown: 'unknown',
};

const CALL_STATE_TONE: Record<ScriptCallState, string> = {
  running: 'text-muted-foreground',
  done: 'text-success',
  failed: 'text-destructive',
  denied: 'text-warning',
  unknown: 'text-warning',
};

function ScriptCallRow({
  call,
  told,
  memoryKey,
}: {
  call: ScriptCallView;
  told: ScriptCallSummary | undefined;
  memoryKey?: string;
}): React.JSX.Element {
  const fold = useWorkFold({
    memoryKey,
    collapsible: true,
    defaultOpen: false,
  });
  const reason =
    call.state === 'failed' ||
    call.state === 'denied' ||
    call.state === 'unknown'
      ? (told?.note ?? firstLine(call.text))
      : null;
  const response = responsePreview(call.text);
  const changeBody = editBodyOf(call);
  return (
    <WorkRow
      data-slot="script-call"
      data-state={call.state}
      title={told?.phrase ?? call.tool}
      detail={
        reason ??
        (told?.args === null || told?.args === undefined ? undefined : (
          <span data-slot="script-call-args">{told.args}</span>
        ))
      }
      state={
        <span
          className={cn(
            'inline-flex items-center gap-[5px] text-[12px] whitespace-nowrap tabular-nums',
            CALL_STATE_TONE[call.state],
          )}>
          {call.state === 'running' ? <Spinner /> : null}
          {CALL_STATE_WORD[call.state]}
        </span>
      }
      fold={{
        toggleLabel: `Details of ${call.tool}`,
        open: fold.open,
        onToggle: fold.toggle,
        onCollapse: fold.collapse,
        onJumpToEnd: fold.jumpToEnd,
        rootRef: fold.rootRef,
      }}>
      <div className="flex flex-col gap-[8px]">
        <div data-slot="script-call-input">
          {changeBody === null ? (
            <CodeBlock
              code={JSON.stringify(maskSecrets(call.input ?? null), null, 2)}
              language="json"
              header
              languageLabel={`geniro.${call.tool}`}
            />
          ) : (
            <ToolBodyView body={changeBody} />
          )}
        </div>
        {response === null ? null : (
          <div data-slot="script-call-response">
            <CodeBlock code={response} header languageLabel="answer" />
          </div>
        )}
      </div>
    </WorkRow>
  );
}

/** An Edit or Write call's change, drawn as the transcript draws a native one; null for any other call. */
function editBodyOf(call: ScriptCallView): ToolBody | null {
  const body = toolInputBody(call.tool, call.input);
  return body?.kind === 'diff' ? body : null;
}

/** A header press that shows one of the script's own sections under the card, open or shut; pressed while shown. */
function ScriptSectionToggle({
  slot,
  label,
  icon,
  pressed,
  onToggle,
}: {
  slot: string;
  label: string;
  icon: React.ReactNode;
  pressed: boolean;
  onToggle: () => void;
}): React.JSX.Element {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      data-slot={slot}
      aria-label={label}
      aria-pressed={pressed}
      title={
        pressed ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`
      }
      onClick={onToggle}
      className="relative after:absolute after:-inset-x-[1px] after:-inset-y-[6px] aria-pressed:bg-accent aria-pressed:text-foreground">
      {icon}
    </Button>
  );
}

function hasOutput(view: ScriptView): boolean {
  return (
    view.answer?.result !== undefined ||
    (view.answer?.logs.length ?? 0) > 0 ||
    view.text !== null
  );
}

function ScriptOutput({ view }: { view: ScriptView }): React.JSX.Element {
  const answer = view.answer;
  const logs = answer?.logs ?? [];
  return (
    <>
      {logs.length === 0 ? null : (
        <div className="flex flex-col gap-[4px]">
          <SectionLabel>Logs</SectionLabel>
          <pre
            data-slot="script-logs"
            className="m-0 max-h-48 overflow-auto rounded-lg bg-muted p-2 font-mono text-[12px] whitespace-pre-wrap">
            {logs.join('\n')}
          </pre>
        </div>
      )}
      {answer?.result !== undefined ? (
        <div className="flex flex-col gap-[4px]">
          <SectionLabel>Result</SectionLabel>
          <CodeBlock
            code={JSON.stringify(maskSecrets(answer.result), null, 2)}
            language="json"
            header
            languageLabel="json"
          />
        </div>
      ) : view.text === null ? null : (
        <div className="flex flex-col gap-[4px]">
          <SectionLabel>Result</SectionLabel>
          <CodeBlock code={view.text} header languageLabel="text" />
        </div>
      )}
    </>
  );
}

/** What the header counts: the Geniro calls it made, else the descriptions it read, else nothing while it runs. */
function countOf(view: ScriptView): string | null {
  if (view.calls.length > 0) {
    return plural(view.calls.length, 'call');
  }
  if (view.status === 'running') {
    return null;
  }
  const described = view.answer?.described.length ?? 0;
  return described > 0
    ? `read ${plural(described, 'description')}`
    : 'no calls';
}

interface ScriptIssue {
  text: string;
  /** The raw error behind `text`, or null when `text` is all there is. */
  detail: string | null;
}

/** Why the script stopped or waits; null when it went through. */
function issueOf(view: ScriptView): ScriptIssue | null {
  const answer = view.answer;
  if (answer !== null) {
    if (view.status === 'waiting' && answer.waiting !== null) {
      return plainIssue(waitingLine(answer.waiting));
    }
    if (answer.error?.kind === 'waiting') {
      return answer.waiting === null
        ? null
        : plainIssue(settledLine(answer.waiting));
    }
    return answer.error === null ? null : errorIssueOf(answer.error);
  }
  return view.status === 'error' ? plainIssue(firstLine(view.text)) : null;
}

function plainIssue(text: string | null): ScriptIssue | null {
  return text === null ? null : { text, detail: null };
}

function errorIssueOf(error: ScriptFailure): ScriptIssue {
  const line = errorLineOf(error);
  const reason = callFailureReason(error.message);
  return reason === null
    ? { text: line, detail: null }
    : { text: reason, detail: line };
}

function errorLineOf(error: ScriptFailure): string {
  const head =
    error.message === '' ? error.kind : `${error.kind}: ${error.message}`;
  return error.line === null ||
    error.message.includes(` — line ${error.line}: `)
    ? head
    : `${head} (line ${error.line})`;
}

function firstLine(text: string | null): string | null {
  const line = (text ?? '').split('\n')[0]?.trim() ?? '';
  return line === '' ? null : line;
}
