import {
  BookOpen,
  Braces,
  ChevronDown,
  FilePlus2,
  GitPullRequest,
  KanbanSquare,
  type LucideIcon,
  MessageSquare,
  Pencil,
  Send,
  Trash2,
} from 'lucide-react';
import { useContext } from 'react';

import { CodeBlock } from '../components/ui/code-block';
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
  type ScriptCallState,
  type ScriptCallView,
  type ScriptFailure,
  type ScriptView,
  scriptViewOf,
  settledLine,
  waitingLine,
} from './script-payload';
import { TaskOpenContext, ThreadOpenContext } from './thread-title';
import { ToolBodyView } from './tool-body-view';
import { type ToolBody, toolInputBody } from './tool-render';
import { plural } from './tool-row-parts';
import type { ToolPair } from './transcript-groups';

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
}: {
  pair: ToolPair;
  memoryKey?: string;
  defaultOpen?: boolean;
}): React.JSX.Element {
  const view = scriptViewOf(pair);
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
    <ScriptOutcome summary={summary} issue={issue} view={view} />
  ) : undefined;
  return (
    <div data-slot="script-card" data-kind={summary.kind} className="min-w-0">
      <BlockShell
        eyebrow="Script"
        eyebrowIcon={KIND_ICON[summary.kind]}
        title={summary.title}
        meta={meta}
        status={view.status}
        statusTitle={issue ?? undefined}
        summary={outcome}
        memoryKey={memoryKey}
        collapsible
        toggleLabel="Script"
        defaultOpen={defaultOpen}>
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
          {view.calls.length === 0 ? null : (
            <WorkRows>
              {view.calls.map((call, index) => (
                <ScriptCallRow
                  key={call.key}
                  call={call}
                  told={summary.calls[index]}
                  memoryKey={
                    memoryKey === undefined
                      ? undefined
                      : `${memoryKey}:${call.key}`
                  }
                />
              ))}
            </WorkRows>
          )}
          <div className="flex flex-col gap-[8px] px-[12px] pt-[4px] pb-[10px]">
            <ScriptFold
              slot="script-code"
              label="Code"
              memoryKey={
                memoryKey === undefined ? undefined : `${memoryKey}:code`
              }>
              {view.code === null ? null : (
                <CodeBlock
                  code={view.code}
                  language="javascript"
                  header
                  languageLabel="javascript"
                />
              )}
            </ScriptFold>
            {hasOutput(view) ? (
              <ScriptFold
                slot="script-output"
                label="Logs and result"
                memoryKey={
                  memoryKey === undefined ? undefined : `${memoryKey}:output`
                }>
                <ScriptOutput view={view} />
              </ScriptFold>
            ) : null}
          </div>
        </div>
      </BlockShell>
    </div>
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
}: {
  summary: ScriptSummary;
  issue: string | null;
  view: ScriptView;
}): React.JSX.Element {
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
          {issue}
        </span>
      )}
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
};

const CALL_STATE_TONE: Record<ScriptCallState, string> = {
  running: 'text-muted-foreground',
  done: 'text-success',
  failed: 'text-destructive',
  denied: 'text-warning',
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
    call.state === 'failed' || call.state === 'denied'
      ? firstLine(call.text)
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

/** A section of the card that stays folded until pressed, remembered per thread. */
function ScriptFold({
  slot,
  label,
  memoryKey,
  children,
}: {
  slot: string;
  label: string;
  memoryKey?: string;
  children: React.ReactNode;
}): React.JSX.Element {
  const fold = useWorkFold({
    memoryKey,
    collapsible: true,
    defaultOpen: false,
  });
  return (
    <div data-slot={slot} className="flex flex-col gap-[6px]">
      <button
        type="button"
        aria-expanded={fold.open}
        onClick={fold.toggle}
        className="flex w-fit items-center gap-[4px] rounded-md text-[12px] text-muted-foreground transition-colors duration-fast hover:text-foreground focus-outline">
        <ChevronDown
          aria-hidden="true"
          className={cn(
            'size-[14px] transition-transform duration-fast ease-standard',
            !fold.open && '-rotate-90',
          )}
        />
        {label}
      </button>
      {fold.open ? children : null}
    </div>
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

/** Why the script stopped or waits; null when it went through. */
function issueOf(view: ScriptView): string | null {
  const answer = view.answer;
  if (answer !== null) {
    if (view.status === 'waiting' && answer.waiting !== null) {
      return waitingLine(answer.waiting);
    }
    if (answer.error?.kind === 'waiting') {
      return answer.waiting === null ? null : settledLine(answer.waiting);
    }
    return answer.error === null ? null : errorLineOf(answer.error);
  }
  return view.status === 'error' ? firstLine(view.text) : null;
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
