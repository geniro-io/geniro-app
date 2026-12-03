import { Braces } from 'lucide-react';

import { CodeBlock } from '../components/ui/code-block';
import { Spinner } from '../components/ui/spinner';
import { cn } from '../components/ui/utils';
import {
  BlockShell,
  SectionLabel,
  useWorkFold,
  WorkRow,
  WorkRows,
} from './block-shell';
import {
  type ScriptCallState,
  type ScriptCallView,
  type ScriptFailure,
  type ScriptView,
  scriptViewOf,
  waitingLine,
} from './script-payload';
import { plural } from './tool-row-parts';
import type { ToolPair } from './transcript-groups';

/**
 * The `execute` call as one block: the script the agent wrote, each geniro
 * call it made with its state and input, the logs and what the script returned.
 * Shut, it names how many calls it made and, when it failed or waits, why.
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
  const issue = issueOf(view);
  return (
    <BlockShell
      eyebrow="Script"
      eyebrowIcon={<Braces aria-hidden="true" />}
      title="Script"
      meta={plural(view.calls.length, 'call')}
      status={view.status}
      statusTitle={issue ?? undefined}
      summary={issue ?? undefined}
      memoryKey={memoryKey}
      collapsible
      toggleLabel="Script"
      defaultOpen={defaultOpen}>
      <div data-slot="script-body" className="flex flex-col gap-[8px]">
        {view.code === null ? null : (
          <CodeBlock
            code={view.code}
            language="javascript"
            header
            languageLabel="javascript"
          />
        )}
        {view.calls.length === 0 ? null : (
          <WorkRows>
            {view.calls.map((call) => (
              <ScriptCallRow
                key={call.key}
                call={call}
                memoryKey={
                  memoryKey === undefined
                    ? undefined
                    : `${memoryKey}:${call.key}`
                }
              />
            ))}
          </WorkRows>
        )}
        {issue === null ? null : (
          <p
            data-slot="script-issue"
            data-state={view.status}
            className={cn(
              'm-0 font-mono text-[12px] break-words',
              view.status === 'error'
                ? 'text-destructive'
                : 'text-muted-foreground',
            )}>
            {issue}
          </p>
        )}
        <ScriptOutput view={view} />
      </div>
    </BlockShell>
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
  memoryKey,
}: {
  call: ScriptCallView;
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
  return (
    <WorkRow
      data-slot="script-call"
      data-state={call.state}
      title={<span className="font-mono">{call.tool}</span>}
      detail={reason ?? undefined}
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
        toggleLabel: `Input of ${call.tool}`,
        open: fold.open,
        onToggle: fold.toggle,
        onCollapse: fold.collapse,
        onJumpToEnd: fold.jumpToEnd,
        rootRef: fold.rootRef,
      }}>
      <CodeBlock
        code={JSON.stringify(call.input ?? null, null, 2)}
        language="json"
        header
        languageLabel="input"
      />
    </WorkRow>
  );
}

function ScriptOutput({
  view,
}: {
  view: ScriptView;
}): React.JSX.Element | null {
  const answer = view.answer;
  const logs = answer?.logs ?? [];
  if (answer?.result === undefined && logs.length === 0 && view.text === null) {
    return null;
  }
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
            code={JSON.stringify(answer.result, null, 2)}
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

/** The line a shut block names: why the script stopped or waits; null when it went through. */
function issueOf(view: ScriptView): string | null {
  const answer = view.answer;
  if (answer !== null) {
    if (view.status === 'waiting' && answer.waiting !== null) {
      return waitingLine(answer.waiting);
    }
    return answer.error === null ? null : errorLineOf(answer.error);
  }
  return view.status === 'error' ? firstLine(view.text) : null;
}

function errorLineOf(error: ScriptFailure): string {
  const head =
    error.message === '' ? error.kind : `${error.kind}: ${error.message}`;
  return error.line === null ? head : `${head} (line ${error.line})`;
}

function firstLine(text: string | null): string | null {
  const line = (text ?? '').split('\n')[0]?.trim() ?? '';
  return line === '' ? null : line;
}
