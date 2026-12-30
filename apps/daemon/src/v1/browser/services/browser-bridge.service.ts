import { randomUUID } from 'node:crypto';

import { Injectable, Logger, Optional } from '@nestjs/common';
import { BaseException } from '@packages/common';

import { awakeTimeout, type AwakeTimer } from '../../../utils/sleep-watch';
import { HomeAsks } from '../../machines/services/home-asks.service';
import {
  ARTIFACT_PREVIEW_REQUEST_TIMEOUT_MS,
  BROWSER_REQUEST_TIMEOUT_MS,
  BROWSER_WAIT_REPLY_MARGIN_MS,
  type BrowserOp,
  type BrowserOutcome,
  BrowserReplySchema,
  type BrowserRequest,
} from '../browser.types';

export const BROWSER_NO_WINDOW_REASON =
  process.platform === 'linux'
    ? 'This Geniro runs on a server without a window, so it has no browser. Check the page from the shell instead, or ask the user to open it.'
    : "No Geniro window on the Mac is connected to the daemon — open or reload Geniro's window, then try again.";
export const BROWSER_WINDOW_DISCONNECTED_REASON =
  "Geniro's window disconnected before the browser answered — try again.";
const timeoutReason = (ms: number): string =>
  `The browser did not answer within ${ms / 1000} s.`;
export const BROWSER_TIMEOUT_REASON = timeoutReason(BROWSER_REQUEST_TIMEOUT_MS);
export const BROWSER_CANCELLED_REASON = 'The call was cancelled.';
export const BROWSER_STOPPED_REASON = 'The user stopped the turn.';

/** The Mac refuses a host its own user has not allowed the chat. */
export const BROWSER_HOST_UNAPPROVED = 'BROWSER_HOST_UNAPPROVED';

export type BrowserRequestEmitter = (
  socketId: string,
  event: 'browser_request' | 'browser_cancel',
  payload: BrowserRequest | { id: string },
) => void;

/** What a chat may have done in the browser of the Mac it was started from: nothing there reads that Mac’s folders or draws this daemon’s pages. */
const HOME_OPS: ReadonlySet<string> = new Set<BrowserOp['kind']>([
  'open',
  'label',
  'navigate',
  'snapshot',
  'click',
  'type',
  'press',
  'select',
  'scroll',
  'screenshot',
  'console',
  'evaluate',
  'waitFor',
  'tabs',
  'close',
  'setCookies',
  'getCookies',
  'clearCookies',
]);
/** Stands for a socket in a request that went to the Mac. */
const HOME = 'home';

function limitOf(op: BrowserOp): number {
  switch (op.kind) {
    case 'waitFor':
      return op.timeoutMs + BROWSER_WAIT_REPLY_MARGIN_MS;
    case 'artifactPreview':
      return ARTIFACT_PREVIEW_REQUEST_TIMEOUT_MS;
    default:
      return BROWSER_REQUEST_TIMEOUT_MS;
  }
}

interface PendingRequest {
  socketId: string;
  runId: string;
  waits: boolean;
  settle: (outcome: BrowserOutcome, answered?: boolean) => void;
}

/**
 * The daemon's one line to the Mac's window: a browser operation goes out as
 * `browser_request` to the most recent desktop socket that offered to host it
 * and is still connected, and its `browser_reply` settles the promise. Never a
 * room, because the operation acts with the Mac's own browser.
 */
@Injectable()
export class BrowserBridgeService {
  private readonly logger = new Logger(BrowserBridgeService.name);
  private emitter: BrowserRequestEmitter | null = null;
  private readonly hostSocketIds: string[] = [];
  private readonly pending = new Map<string, PendingRequest>();

  constructor(@Optional() private readonly home?: HomeAsks) {}

  /** Done here for a chat that runs on another machine, once its door let it in. */
  async requestFrom(
    asked: Omit<BrowserRequest, 'id' | 'op'> & { op: { kind: string } },
  ): Promise<BrowserOutcome> {
    return HOME_OPS.has(asked.op.kind)
      ? this.request({ ...asked, op: asked.op as BrowserOp })
      : {
          status: 'failed',
          reason: `${asked.op.kind} is not asked of the Mac`,
        };
  }

  attachEmitter(emit: BrowserRequestEmitter): void {
    this.emitter = emit;
  }

  register(socketId: string): void {
    this.forget(socketId);
    this.hostSocketIds.push(socketId);
  }

  unregister(socketId: string): void {
    if (!this.forget(socketId)) {
      return;
    }
    this.failWhere(
      (entry) => entry.socketId === socketId,
      BROWSER_WINDOW_DISCONNECTED_REASON,
    );
  }

  hasHost(): boolean {
    return this.hostSocketId() !== null && this.emitter !== null;
  }

  /** `memberId` is who asks, for what goes to the Mac. */
  request(
    { memberId, ...req }: Omit<BrowserRequest, 'id'> & { memberId?: string },
    signal?: AbortSignal,
  ): Promise<BrowserOutcome> {
    const atHome =
      this.home?.isAway(req.runId) === true && HOME_OPS.has(req.op.kind);
    const socketId = atHome ? HOME : this.hostSocketId();
    const emit = this.emitter;
    if (socketId === null || (emit === null && !atHome)) {
      return Promise.resolve({
        status: 'failed',
        reason: BROWSER_NO_WINDOW_REASON,
      });
    }
    if (signal?.aborted) {
      return Promise.resolve({
        status: 'failed',
        reason: BROWSER_CANCELLED_REASON,
      });
    }
    const id = randomUUID();
    const waits =
      req.op.kind === 'waitFor' || req.op.kind === 'artifactPreview';
    const limitMs = limitOf(req.op);
    return new Promise<BrowserOutcome>((resolve) => {
      let timer: AwakeTimer | null = null;
      const onAbort = (): void =>
        settle({ status: 'failed', reason: BROWSER_CANCELLED_REASON });
      const settle = (outcome: BrowserOutcome, answered = false): void => {
        if (!this.pending.delete(id)) {
          return;
        }
        timer?.clear();
        signal?.removeEventListener('abort', onAbort);
        // A request given up on here would go on running in the window.
        if (waits && !answered) {
          this.cancel(socketId, id);
        }
        resolve(outcome);
      };
      this.pending.set(id, { socketId, runId: req.runId, waits, settle });
      timer = awakeTimeout(
        () =>
          settle({
            status: 'failed',
            reason: timeoutReason(limitMs),
            failure: 'timeout',
          }),
        limitMs,
      );
      signal?.addEventListener('abort', onAbort, { once: true });
      try {
        if (atHome) {
          this.askHome(id, req, memberId ?? '');
        } else {
          emit?.(socketId, 'browser_request', { ...req, id });
        }
      } catch (err) {
        this.logger.warn(
          `failed to send browser_request: ${err instanceof Error ? err.message : String(err)}`,
        );
        settle({
          status: 'failed',
          reason: BROWSER_WINDOW_DISCONNECTED_REASON,
        });
      }
    });
  }

  /** The Mac hears who asks for what and judges it by its own records; one given up on ends there by its own limit. */
  private askHome(
    id: string,
    { runId, op }: Omit<BrowserRequest, 'id'>,
    memberId: string,
  ): void {
    void this.home
      ?.ask(runId, { kind: 'browser', memberId, op })
      .catch((error: unknown): BrowserOutcome => {
        const reason = error instanceof Error ? error.message : String(error);
        return error instanceof BaseException
          ? {
              status: 'failed',
              reason,
              ...(error.errorCode === BROWSER_HOST_UNAPPROVED
                ? { unapproved: true as const }
                : {}),
            }
          : { status: 'failed', reason, failure: 'internal' };
      })
      .then((outcome) => this.pending.get(id)?.settle(outcome, true));
  }

  reply(socketId: string, raw: unknown): void {
    if (!this.hostSocketIds.includes(socketId)) {
      this.logger.debug('ignored a browser_reply from an unregistered socket');
      return;
    }
    const parsed = BrowserReplySchema.safeParse(raw);
    if (!parsed.success) {
      this.logger.debug('ignored a malformed browser_reply');
      return;
    }
    const reply = parsed.data;
    const entry = this.pending.get(reply.id);
    if (!entry || entry.socketId !== socketId) {
      return;
    }
    if (reply.ok) {
      entry.settle(
        {
          status: 'done',
          text: reply.text,
          ...(reply.png === undefined ? {} : { png: reply.png }),
          ...(reply.viewPng === undefined ? {} : { viewPng: reply.viewPng }),
          ...(reply.tab === undefined ? {} : { tab: reply.tab }),
          ...(reply.shots === undefined ? {} : { shots: reply.shots }),
          ...(reply.pictureHeight === undefined
            ? {}
            : { pictureHeight: reply.pictureHeight }),
        },
        true,
      );
    } else {
      entry.settle(
        {
          status: 'failed',
          reason: reply.error,
          ...(reply.failure === undefined ? {} : { failure: reply.failure }),
        },
        true,
      );
    }
  }

  rejectRun(runId: string, reason: string): void {
    this.failWhere((entry) => entry.runId === runId, reason);
  }

  /** The user's Stop ends a run's waits at once; its other operations are short and finish. */
  stopWaits(runId: string): void {
    this.failWhere(
      (entry) => entry.runId === runId && entry.waits,
      BROWSER_STOPPED_REASON,
      { stopped: true },
    );
  }

  private cancel(socketId: string, id: string): void {
    try {
      if (socketId !== HOME) {
        this.emitter?.(socketId, 'browser_cancel', { id });
      }
    } catch (err) {
      this.logger.warn(
        `failed to send browser_cancel: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  private hostSocketId(): string | null {
    return this.hostSocketIds.at(-1) ?? null;
  }

  private forget(socketId: string): boolean {
    const index = this.hostSocketIds.indexOf(socketId);
    if (index === -1) {
      return false;
    }
    this.hostSocketIds.splice(index, 1);
    return true;
  }

  private failWhere(
    matches: (entry: PendingRequest) => boolean,
    reason: string,
    mark: { stopped?: true } = {},
  ): void {
    for (const entry of [...this.pending.values()]) {
      if (matches(entry)) {
        entry.settle({ status: 'failed', reason, ...mark });
      }
    }
  }
}
