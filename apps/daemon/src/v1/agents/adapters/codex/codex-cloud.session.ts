import { randomUUID } from 'node:crypto';

import { buildChildEnv } from '../../utils/child-env';
import type { CloudState } from '../../utils/cloud-state';
import { createGroupTerminator } from '../../utils/kill-tree';
import { NdjsonBuffer } from '../../utils/ndjson-buffer';
import {
  defaultSpawn,
  type SessionLogger,
  type SpawnedProcess,
  type SpawnFn,
} from '../../utils/spawn-cli';
import type {
  AgentEvent,
  AgentSession,
  AgentTurnHandle,
  AgentTurnInput,
  SessionCloseCause,
} from '../adapter.types';
import type { CloudTurn } from '../cloud/cloud.types';
import { readCodexCloudLine } from './utils/codex-cloud-events.utils';

/** codex passes the stop on and waits for the cloud to answer it. */
const STOP_WAIT_MS = 30_000;
const STDERR_KEPT_CHARS = 4_000;
const STOP_NOT_CONFIRMED =
  'Codex did not confirm the stop. The agent may still be working: open it in ChatGPT to be sure.';
/** Where a conversation is read and answered: codex prints no address of its own. */
const CODEX_CLOUD_URL = 'https://chatgpt.com/codex';

export interface CodexCloudOptions {
  command: string;
  env: Record<string, string>;
  promptText: (input: AgentTurnInput) => string;
  spawn?: SpawnFn | undefined;
  logger?: SessionLogger | undefined;
}

/** One turn of `codex exec --cloud`: the process only watches an agent that works elsewhere. */
export function codexCloudSession(
  options: CodexCloudOptions,
  cloud: CloudTurn,
): AgentSession {
  let turn: CodexCloudTurn | null = null;
  let closeCause: SessionCloseCause | null = null;
  const closed = Promise.withResolvers<void>();
  return {
    startTurn: (input, onEvent) => {
      if (turn !== null) {
        return null;
      }
      turn = new CodexCloudTurn(options, cloud, input, onEvent);
      void turn.gone.then(() => closed.resolve());
      return turn;
    },
    ask: () => Promise.resolve(null),
    idle: false,
    get alive() {
      return turn?.ended !== true;
    },
    retired: false,
    shellsRunning: 0,
    detachedRunning: 0,
    recordedGroupsOf: () => null,
    runningCommands: [],
    endedRunning: null,
    get pid() {
      return turn?.pid ?? null;
    },
    parked: false,
    close: (cause) => {
      closeCause = cause ?? closeCause;
      if (turn === null) {
        closed.resolve();
      } else if (closeCause === 'user-stop') {
        turn.cancel();
      } else {
        turn.leave(closeCause === 'shutdown');
      }
    },
    noteCloseCause: (cause) => {
      closeCause = cause;
    },
    get closeCause() {
      return closeCause;
    },
    closed: closed.promise,
  };
}

class CodexCloudTurn implements AgentTurnHandle {
  readonly done: Promise<void>;
  /** The process has ended, which a Stop given up on does not wait for. */
  readonly gone: Promise<void>;
  ended = false;
  detached = false;

  private state: CloudState;
  private child: SpawnedProcess | null = null;
  private readonly settled = Promise.withResolvers<void>();
  private readonly exited = Promise.withResolvers<void>();
  private readonly turnId = randomUUID().slice(0, 8);
  private readonly opened = new Set<string>();
  private stopping = false;
  /** This command has opened its conversation, which it does before it sends anything. */
  private threadNamed = false;
  private stderr = '';
  private finalText: string | null = null;
  /** How the turn ends once its process has, when codex said so. */
  private ending: AgentEvent | null = null;
  private trouble: string | null = null;

  constructor(
    private readonly options: CodexCloudOptions,
    private readonly cloud: CloudTurn,
    private readonly input: AgentTurnInput,
    private readonly onEvent: (event: AgentEvent) => void,
  ) {
    this.state = cloud.state;
    this.done = this.settled.promise;
    this.gone = this.exited.promise;
    if (cloud.attach) {
      // codex can only send, so what the agent did meanwhile is read on its site.
      queueMicrotask(() => {
        this.outcome(
          'unknown',
          'Geniro was closed while Codex worked in the cloud. The agent went on without it: open it in ChatGPT to see how it ended.',
        );
        this.exited.resolve();
      });
      return;
    }
    void this.start().catch((error: unknown) => {
      this.fail(error instanceof Error ? error.message : String(error));
      this.exited.resolve();
    });
  }

  get pid(): number | null {
    return this.child?.pid ?? null;
  }

  /**
   * The user's Stop. One SIGINT and nothing else: codex tells the cloud on the
   * first and quits on a second, and any other signal leaves the agent working.
   */
  cancel(): void {
    if (this.ended || this.stopping) {
      return;
    }
    this.stopping = true;
    if (this.child !== null) {
      this.interrupt(this.child);
    }
  }

  detach(): void {
    this.leave(true);
  }

  leave(now: boolean): void {
    if (this.ended || (this.stopping && !now)) {
      return;
    }
    this.detached = true;
    this.ended = true;
    this.settled.resolve();
    if (this.child !== null) {
      this.dismiss(this.child);
    }
  }

  respondApproval(): boolean {
    return false;
  }

  attributableDelegate(): null {
    return null;
  }

  setApprovalMode(): boolean {
    return false;
  }

  /** codex takes no message into a turn that runs in the cloud. */
  sendUserMessage(): boolean {
    return false;
  }

  private async start(): Promise<void> {
    const { agentId, folder, outcome } = this.state;
    if (agentId === null && outcome !== null) {
      this.emit({
        type: 'notice',
        message:
          'Geniro never learned which conversation your message before opened, so this one opens another. The first may still be working: look in ChatGPT.',
        severity: 'warning',
        caption: 'a new conversation',
      });
    }
    this.state = {
      ...this.state,
      sending: true,
      stopping: false,
      outcome: null,
      url: CODEX_CLOUD_URL,
    };
    await this.cloud.save(this.state);
    if (this.detached) {
      this.exited.resolve();
      return;
    }
    if (this.stopping) {
      this.state = { ...this.state, sending: false };
      this.end({ type: 'turn_cancelled' });
      this.exited.resolve();
      return;
    }
    const images = (this.input.images ?? []).flatMap(({ path }) => [
      '-i',
      path,
    ]);
    const child = (this.options.spawn ?? defaultSpawn)(
      this.options.command,
      agentId === null
        ? [
            'exec',
            '--cloud',
            ...(this.input.model ? ['-m', this.input.model] : []),
            // It takes every word up to the next option as a picture.
            ...images,
            '--json',
            '-',
          ]
        : ['exec', 'resume', '--cloud', agentId, ...images, '--json', '-'],
      { cwd: folder ?? this.input.cwd, env: buildChildEnv(this.options.env) },
    );
    this.child = child;
    const lines = new NdjsonBuffer({
      onObject: (line) => this.read(line),
      onParseError: (line) => this.unread(line),
    });
    child.stdout?.setEncoding('utf8');
    child.stdout?.on('data', (chunk: string) => lines.push(chunk));
    child.stderr?.setEncoding('utf8');
    child.stderr?.on('data', (chunk: string) => {
      this.stderr = `${this.stderr}${chunk}`.slice(-STDERR_KEPT_CHARS);
    });
    child.on('error', (error) => {
      this.fail(error.message);
      this.exited.resolve();
    });
    child.on('close', (code, signal) => {
      lines.flush();
      this.close({ code, signal });
      this.exited.resolve();
    });
    child.stdin?.on('error', () => undefined);
    child.stdin?.end(this.options.promptText(this.input));
  }

  private read(value: unknown): void {
    const line = readCodexCloudLine(value, this.turnId, this.opened);
    switch (line?.type) {
      case undefined:
        this.unread(JSON.stringify(value));
        return;
      case 'thread':
        this.threadNamed = true;
        this.state = { ...this.state, agentId: line.threadId, sending: false };
        this.emit({ type: 'session', sessionId: line.threadId });
        // Kept ahead of the first row: without it the conversation is lost.
        void this.cloud.save(this.state);
        return;
      case 'events':
        for (const event of line.events) {
          this.finalText = event.type === 'text' ? event.text : this.finalText;
          this.emit(event);
        }
        return;
      case 'completed':
        this.ending = {
          type: 'turn_complete',
          usage: line.usage,
          stopReason: null,
          finalText: this.finalText,
        };
        return;
      case 'failed':
        this.ending = { type: 'error', message: line.message };
        return;
      case 'trouble':
        this.trouble = line.message;
    }
  }

  private unread(line: string): void {
    this.options.logger?.debug?.(
      `codex cloud: a line this Geniro does not know: ${line.slice(0, 300)}`,
    );
  }

  /** The process is gone: what it said last tells how the turn ended. */
  private close(exit: {
    code: number | null;
    signal: NodeJS.Signals | null;
  }): void {
    if (this.ended) {
      return;
    }
    const thread = /Check Cloud thread (\S+) .*before retrying submission/.exec(
      this.stderr,
    )?.[1];
    if (thread !== undefined) {
      // Without it the next message would open a second conversation.
      this.state = { ...this.state, agentId: thread };
      this.emit({ type: 'session', sessionId: thread });
    }
    if (this.ending !== null) {
      this.end(this.ending);
    } else if (/already has an active turn/.test(this.stderr)) {
      this.fail(
        'The agent is still working in Codex’s cloud, so your message was not sent. Try again when it is done.',
      );
    } else if (this.stopping) {
      if (this.stopWasTaken(exit)) {
        this.end({ type: 'turn_cancelled' });
      } else {
        this.stopNotConfirmed();
      }
    } else if (/waiting for approval or user input/.test(this.stderr)) {
      this.outcome('asked');
    } else if (thread !== undefined) {
      this.outcome(
        'not-confirmed',
        'Codex could not find out whether the cloud got your message. Open the conversation in ChatGPT before you send it again.',
      );
    } else if (/disconnected/.test(this.stderr)) {
      this.outcome(
        'unknown',
        'Codex lost its connection to the cloud. The agent may have gone on: open it in ChatGPT to see how it ended.',
      );
    } else {
      this.fail(
        this.trouble ??
          lastLineOf(this.stderr) ??
          'Codex ended without an answer',
      );
    }
  }

  /**
   * Read in codex-rs/exec of 0.177.4: once the cloud says the turn was
   * interrupted codex leaves with 1 and no words, and whatever else ends it is
   * an `Error:` line. A signal ends it only before it has sent anything.
   */
  private stopWasTaken({
    code,
    signal,
  }: {
    code: number | null;
    signal: NodeJS.Signals | null;
  }): boolean {
    return this.threadNamed
      ? code === 1 && !/^Error: /m.test(this.stderr)
      : signal === 'SIGINT';
  }

  private interrupt(child: SpawnedProcess): void {
    child.kill('SIGINT');
    const deadline = setTimeout(() => {
      this.stopNotConfirmed();
      this.dismiss(child);
    }, STOP_WAIT_MS);
    void this.gone.then(() => clearTimeout(deadline));
  }

  private stopNotConfirmed(): void {
    this.state = { ...this.state, stopping: !this.ended };
    this.outcome('not-confirmed', STOP_NOT_CONFIRMED);
  }

  /** Ends the watcher here. The agent in the cloud works on. */
  private dismiss(child: SpawnedProcess): void {
    const terminator = createGroupTerminator(child);
    terminator.terminate();
    void this.gone.then(() => terminator.disarm());
  }

  private outcome(
    outcome: NonNullable<CloudState['outcome']>,
    message?: string,
  ): void {
    if (this.ended) {
      return;
    }
    if (message !== undefined) {
      this.emit({
        type: 'notice',
        message,
        severity: 'warning',
        caption: outcome === 'unknown' ? 'outcome unknown' : 'not confirmed',
      });
    }
    this.state = { ...this.state, outcome, sending: false };
    this.end({ type: 'turn_cancelled', outcome });
  }

  private fail(message: string): void {
    this.state = { ...this.state, sending: false };
    this.end({ type: 'error', message });
  }

  private emit(event: AgentEvent): void {
    if (!this.ended) {
      this.onEvent({ ...event, cloudState: this.state });
    }
  }

  private end(event: AgentEvent): void {
    if (this.ended) {
      return;
    }
    this.emit(event);
    this.ended = true;
    this.settled.resolve();
  }
}

function lastLineOf(text: string): string | null {
  return (
    text
      .trim()
      .split('\n')
      .at(-1)
      ?.replace(/^Error: /, '')
      .trim() || null
  );
}
