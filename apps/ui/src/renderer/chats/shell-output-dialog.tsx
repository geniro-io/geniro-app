import { TerminalIcon } from 'lucide-react';
import { Fragment, useEffect, useLayoutEffect, useRef, useState } from 'react';

import { CopyButton } from '../components/copy-button';
import { ErrorText } from '../components/error-text';
import { stripAnsi } from '../components/ui/ansi';
import { AnsiText } from '../components/ui/ansi-text';
import { Button } from '../components/ui/button';
import { Dialog } from '../components/ui/dialog';
import { FOCUSABLE_SELECTOR } from '../components/ui/focus-trap';
import { focusOnNothing } from '../components/ui/return-focus';
import { Spinner } from '../components/ui/spinner';
import { useUnread } from '../components/use-retried-read';
import { useSecondNow } from '../components/use-second-tick';
import { formatElapsed } from './live-row';
import { ProcessPlaceLines } from './process-place';
import { RUN_STATUS_META } from './run-status';
import { RUN_STATUS_OF_SHELL, type ShellRun } from './shell-activity';

/**
 * The TERMINAL behind one command — what a shell in the panel has printed.
 *
 * Two sources answer it and the daemon picks between them: a DETACHED command's
 * output is a file the CLI is still appending to (tailed, so the view follows a
 * `pnpm dev` as it starts up), a FOREGROUND one's is the tool reply already in
 * the transcript.
 *
 * POLLED while the command is running, and only then; a finished command is read
 * once, since nothing more can arrive.
 */

/** How often a running command's output is re-read. */
const POLL_MS = 2_000;

export function ShellOutputDialog({
  shell,
  onClose,
  load,
  onStop,
}: {
  /** The command to show, or null when nothing is open. */
  shell: ShellRun | null;
  onClose: () => void;
  /** Read this run's output for one tool call. */
  load: (callId: string) => Promise<{
    text: string;
    truncated: boolean;
    unavailableReason: string | null;
  }>;
  /** Stop the command and answer why it did not stop, or null; absent, the dialog offers no Stop. */
  onStop?: (callId: string) => Promise<string | null>;
}): React.JSX.Element | null {
  const [text, setText] = useState('');
  const [truncated, setTruncated] = useState(false);
  const [reason, setReason] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [stoppingIds, setStoppingIds] = useState<ReadonlySet<string>>(
    new Set(),
  );
  const [stopErrors, setStopErrors] = useState<ReadonlyMap<string, string>>(
    new Map(),
  );
  const shownRef = useRef<string | null>(null);
  const boxRef = useRef<HTMLPreElement | null>(null);
  // A reader who scrolled up is reading something; a poll must not pull them
  // back to the bottom every two seconds.
  const [pinned, setPinned] = useState(true);
  const callId = shell?.id ?? null;
  const stopping = callId !== null && stoppingIds.has(callId);
  const live = shell?.status === 'running';
  const now = useSecondNow(shell !== null);
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const wasLive = useRef(live);
  const { unread, attempt } = useUnread();

  useLayoutEffect(() => {
    const ended = wasLive.current && !live;
    wasLive.current = live;
    if (!ended || !focusOnNothing(document.activeElement)) {
      return;
    }
    bodyRef.current
      ?.closest('[role="dialog"]')
      ?.querySelector('[data-slot="dialog-title"]')
      ?.querySelector<HTMLElement>(FOCUSABLE_SELECTOR)
      ?.focus({ preventScroll: true });
  }, [live]);

  useEffect(() => {
    // Blank between commands only: a poll, or the command settling, refreshes
    // what is on screen.
    setText('');
    setTruncated(false);
    setReason(null);
    setError(null);
    setPinned(true);
  }, [callId]);

  useEffect(() => {
    unread.current = callId !== null;
    if (callId === null) {
      return;
    }
    let cancelled = false;
    const read = async (): Promise<void> => {
      setLoading(true);
      try {
        const output = await load(callId);
        if (cancelled) {
          return;
        }
        unread.current = false;
        setText(output.text);
        setTruncated(output.truncated);
        setReason(output.unavailableReason);
        setError(null);
      } catch (cause) {
        if (!cancelled) {
          setError(cause instanceof Error ? cause.message : String(cause));
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    };
    void read();
    if (!live) {
      return () => {
        cancelled = true;
      };
    }
    const timer = window.setInterval(() => void read(), POLL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [callId, live, load, attempt]);

  useEffect(() => {
    shownRef.current = callId;
  }, [callId]);

  useEffect(() => {
    const box = boxRef.current;
    if (box !== null && pinned) {
      box.scrollTop = box.scrollHeight;
    }
  }, [text, pinned]);

  if (shell === null) {
    return null;
  }

  const [state = '', ...details] = live
    ? [
        'running',
        formatElapsed(now - Date.parse(shell.startedAt)),
        ...(shell.background ? ['detached'] : []),
      ]
    : [
        shell.status === 'ended'
          ? 'ended'
          : RUN_STATUS_META[RUN_STATUS_OF_SHELL[shell.status]].label,
        ...(shell.background ? ['detached'] : []),
        ...(shell.exitCode === null ? [] : [`exit ${shell.exitCode}`]),
        startedLabel(shell.startedAt, now),
      ];

  const stop = async (): Promise<void> => {
    if (onStop === undefined || callId === null || stoppingIds.has(callId)) {
      return;
    }
    const stopped = callId;
    setStoppingIds((held) => new Set(held).add(stopped));
    setStopErrors((held) => withoutError(held, stopped));
    try {
      const failure = await onStop(stopped);
      if (failure === null) {
        if (shownRef.current === stopped) {
          setError(null);
        }
      } else {
        setStopErrors((held) => new Map(held).set(stopped, failure));
      }
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      setStopErrors((held) => new Map(held).set(stopped, message));
    } finally {
      setStoppingIds((held) => withoutId(held, stopped));
    }
  };
  const shownError =
    error ?? (callId === null || !live ? null : stopErrors.get(callId));

  return (
    <Dialog
      open
      onClose={onClose}
      title={
        <span className="flex min-w-0 flex-1 items-center gap-x-[8px] max-sm:flex-wrap">
          <TerminalIcon
            aria-hidden="true"
            className="size-[14px] shrink-0 text-muted-foreground"
          />
          <span className="min-w-0 truncate font-mono text-[13px] font-medium text-foreground max-sm:flex-1 max-sm:basis-0">
            {shell.byProcess?.programs ?? shell.command}
          </span>
          {shell.byProcess !== undefined ? null : (
            <CopyButton text={shell.command} label="Copy the command" />
          )}
          <span
            aria-hidden="true"
            className="hidden h-0 basis-full max-sm:block"
          />
          <span className="flex min-w-0 text-[12px] font-normal whitespace-nowrap text-muted-foreground sm:shrink-0 max-sm:block max-sm:flex-1 max-sm:basis-0 max-sm:pl-[22px] max-sm:whitespace-normal">
            <span className="shrink-0">{state}</span>
            {details.length === 0 ? null : (
              <span className="min-w-0 truncate max-sm:overflow-visible max-sm:whitespace-normal">
                <span className="whitespace-pre"> · </span>
                {details.map((part, at) => (
                  <Fragment key={part}>
                    {at === 0 ? null : ' · '}
                    <span className="whitespace-nowrap">{part}</span>
                  </Fragment>
                ))}
              </span>
            )}
          </span>
          {live && onStop !== undefined ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="ml-auto shrink-0 text-destructive"
              busy={stopping}
              onClick={() => void stop()}>
              Stop
            </Button>
          ) : null}
        </span>
      }
      className="w-full max-w-[640px]">
      <div ref={bodyRef} className="flex min-w-0 flex-col gap-[8px]">
        {shell.byProcess ? <ProcessPlaceLines place={shell.byProcess} /> : null}
        {live && shell.stops !== undefined && shell.stops.processes > 1 ? (
          <p
            data-slot="command-stop"
            className="m-0 text-[12px] [overflow-wrap:anywhere] text-muted-foreground max-sm:text-[13px]">
            {`Stop ends ${shell.stops.processes} processes: ${shell.stops.lines.join('; ')}.${shell.stops.shared ? ' Another running command matches some of these too, and may end with this one.' : ''}`}
          </p>
        ) : null}
        {shell.description === null ? null : (
          <p className="m-0 text-[12px] text-muted-foreground">
            {shell.description}
          </p>
        )}
        {reason === null ? (
          <pre
            ref={boxRef}
            data-slot="shell-output"
            onScroll={(event) => {
              const box = event.currentTarget;
              setPinned(
                box.scrollHeight - box.scrollTop - box.clientHeight < 24,
              );
            }}
            className="m-0 max-h-[24rem] min-h-[8rem] overflow-auto rounded-card bg-window px-[16px] py-[12px] font-mono text-[12px] leading-[1.5] whitespace-pre-wrap break-words text-foreground">
            {text === '' && loading ? (
              'Reading…'
            ) : (
              // The command's own colours, from its escape sequences.
              <AnsiText text={text} />
            )}
          </pre>
        ) : (
          <p className="m-0 rounded-card bg-window px-[16px] py-[12px] text-[12px] text-muted-foreground">
            {reason}
          </p>
        )}
        {truncated ? (
          <p className="m-0 text-[11px] text-muted-foreground">
            Showing the end of a longer output — earlier lines are in the file
            the command is writing.
          </p>
        ) : null}
        {text === '' ? null : (
          <div className="flex items-center justify-end">
            <CopyButton text={stripAnsi(text)} label="Copy the output" />
          </div>
        )}
        {loading && text === '' ? (
          <span className="flex items-center gap-[6px] text-[12px] text-muted-foreground">
            <Spinner className="size-[12px]" />
          </span>
        ) : null}
        {shownError === null || shownError === undefined ? null : (
          <ErrorText className="text-xs">{shownError}</ErrorText>
        )}
      </div>
    </Dialog>
  );
}

function withoutId(held: ReadonlySet<string>, id: string): ReadonlySet<string> {
  const next = new Set(held);
  next.delete(id);
  return next;
}

function withoutError(
  held: ReadonlyMap<string, string>,
  id: string,
): ReadonlyMap<string, string> {
  const next = new Map(held);
  next.delete(id);
  return next;
}

/** `started 2m 10s ago`, or `start time unknown`. */
function startedLabel(startedAt: string, now: number): string {
  const started = Date.parse(startedAt);
  if (Number.isNaN(started)) {
    return 'start time unknown';
  }
  return `started ${formatElapsed(now - started)} ago`;
}
