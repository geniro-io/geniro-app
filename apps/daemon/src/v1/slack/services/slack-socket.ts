import { randomInt } from 'node:crypto';

import WebSocket from 'ws';
import { z } from 'zod';

import { SlackApiError } from './slack-api.client';

const PING_MS = 20_000;
const HANDSHAKE_MS = 10_000;
const MAX_PAYLOAD_BYTES = 4 * 1024 * 1024;
const RETRY_MS = [1_000, 2_000, 5_000, 15_000, 30_000, 60_000];

const FrameSchema = z.object({
  type: z.string(),
  envelope_id: z.string().optional(),
  payload: z.unknown().optional(),
  reason: z.string().optional(),
  num_connections: z.number().optional(),
});

export type SocketNews =
  | {
      state: 'connected';
      /** Connections of the same app that are not this one's: during a renewal it holds two. */
      others: number;
    }
  | {
      state: 'offline' | 'failed';
      problem: string;
      /** Slack's word for why it failed; null where it gave none. */
      code: string | null;
    };

export interface SlackSocketOptions {
  /** A fresh one-time address for each connection. */
  address: () => Promise<string>;
  /** Hand an event on; `taken` tells Slack it arrived, and one never told is sent again. */
  deliver: (type: string, payload: unknown, taken: () => void) => void;
  news: (news: SocketNews) => void;
}

/**
 * The one outbound connection Slack sends its events over (Socket Mode). Slack
 * renews it every few hours and says so first: the next one is opened before
 * the old one goes, so nothing falls between them.
 */
export class SlackSocket {
  private current: WebSocket | null = null;
  private readonly open = new Set<WebSocket>();
  private retry: NodeJS.Timeout | null = null;
  private failures = 0;
  private stopped = false;

  constructor(private readonly options: SlackSocketOptions) {}

  start(): void {
    void this.dial();
  }

  stop(): void {
    this.stopped = true;
    if (this.retry !== null) {
      clearTimeout(this.retry);
    }
    for (const socket of this.open) {
      socket.terminate();
    }
  }

  private async dial(): Promise<void> {
    let address: string;
    try {
      address = await this.options.address();
    } catch (error) {
      if (error instanceof SlackApiError && !error.passing) {
        this.fail(error.message, error.code);
      } else {
        this.dialLater(
          error instanceof SlackApiError ? error.retryAfterMs : null,
        );
      }
      return;
    }
    if (!this.stopped) {
      this.attach(
        new WebSocket(address, {
          handshakeTimeout: HANDSHAKE_MS,
          maxPayload: MAX_PAYLOAD_BYTES,
          followRedirects: false,
        }),
      );
    }
  }

  private attach(socket: WebSocket): void {
    this.current = socket;
    this.open.add(socket);
    let heard = true;
    const alive = (): void => {
      heard = true;
    };
    const watch = setInterval(() => {
      if (!heard) {
        socket.terminate();
        return;
      }
      heard = false;
      if (socket.readyState === WebSocket.OPEN) {
        socket.ping();
      }
    }, PING_MS);
    watch.unref();
    socket.on('pong', alive);
    socket.on('ping', alive);
    socket.on('message', (data) => {
      alive();
      this.read(socket, (data as Buffer).toString('utf8'));
    });
    // A `close` always follows, and that is where it is dealt with.
    socket.on('error', () => undefined);
    socket.on('close', () => {
      clearInterval(watch);
      this.open.delete(socket);
      if (this.current === socket) {
        this.current = null;
        this.dialLater(null);
      }
    });
  }

  private read(socket: WebSocket, text: string): void {
    const frame = parsed(text);
    if (frame === null || this.stopped) {
      return;
    }
    switch (frame.type) {
      case 'hello':
        this.failures = 0;
        this.options.news({
          state: 'connected',
          others: (frame.num_connections ?? 1) - this.open.size,
        });
        return;
      case 'disconnect':
        if (frame.reason === 'link_disabled') {
          this.fail('Socket Mode is switched off in the Slack app', null);
        } else if (this.current === socket) {
          this.current = null;
          void this.dial();
        }
        return;
      default:
        this.options.deliver(frame.type, frame.payload, () => {
          if (socket.readyState === WebSocket.OPEN) {
            socket.send(JSON.stringify({ envelope_id: frame.envelope_id }));
          }
        });
    }
  }

  private fail(problem: string, code: string | null): void {
    if (!this.stopped) {
      this.stop();
      this.options.news({ state: 'failed', problem, code });
    }
  }

  private dialLater(waitMs: number | null): void {
    if (this.stopped) {
      return;
    }
    this.options.news({
      state: 'offline',
      problem: 'Slack cannot be reached',
      code: null,
    });
    const wait =
      waitMs ?? RETRY_MS[Math.min(this.failures, RETRY_MS.length - 1)]!;
    this.failures += 1;
    this.retry = setTimeout(() => void this.dial(), wait + randomInt(500));
    this.retry.unref();
  }
}

function parsed(text: string): z.infer<typeof FrameSchema> | null {
  try {
    return FrameSchema.safeParse(JSON.parse(text)).data ?? null;
  } catch {
    return null;
  }
}
