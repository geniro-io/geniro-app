import { setTimeout as sleep } from 'node:timers/promises';

import { GeniroError } from './error.js';
import { framesOf } from './frames.js';
import type {
  Answer,
  Chat,
  ChatFrame,
  ChatPage,
  ChatReading,
  ChatStatus,
  Sent,
  StartInput,
} from './types.js';

const TRIES = 3;
/** A follower that was connected once waits through a restart or an update of Geniro. */
const RECONNECT_TRIES = 20;
const FIRST_PAUSE_MS = 250;
const LONGEST_PAUSE_MS = 5_000;
/** Geniro gives a sign of life every 15 seconds; a connection silent for this long is dead. */
const SILENCE_MS = 45_000;

const LOOPBACK = ['localhost', '127.0.0.1', '[::1]'];

export interface GeniroClientOptions {
  /** Where Geniro answers: `https://…`, or `http://` on this machine alone. */
  url: string;
  /** An access key of that Geniro. */
  key: string;
}

export interface CallOptions {
  /** Gives the call up. What had already left for Geniro may still be done there. */
  signal?: AbortSignal;
}

export interface RepeatOptions extends CallOptions {
  /** The same one again means the same start or message again, never a second one. Left out, one is made up. */
  idempotencyKey?: string;
}

/** The chats of one Geniro, for a program that holds an access key of it. */
export class GeniroClient {
  private readonly base: URL;
  private readonly key: string;

  constructor({ url, key }: GeniroClientOptions) {
    this.base = addressOf(url);
    this.key = key;
  }

  start(
    { agent, project, message }: StartInput,
    { idempotencyKey = crypto.randomUUID(), signal }: RepeatOptions = {},
  ): Promise<Chat> {
    return this.json('POST', 'chats', {
      body: { agent, project, message },
      idempotencyKey,
      signal,
    });
  }

  list(
    query: { project?: string; limit?: number; before?: string } = {},
    { signal }: CallOptions = {},
  ): Promise<ChatPage> {
    return this.json('GET', 'chats', { query, signal });
  }

  read(
    id: string,
    query: { after?: number; limit?: number } = {},
    { signal }: CallOptions = {},
  ): Promise<ChatReading> {
    return this.json('GET', chatPath(id), { query, signal });
  }

  /**
   * Every event after `after`, each once, and the state between them, until
   * `signal` aborts or the reader leaves the loop. A dropped connection is
   * made again and goes on where it was cut.
   */
  async *follow(
    id: string,
    { after = -1, signal }: { after?: number; signal?: AbortSignal } = {},
  ): AsyncGenerator<ChatFrame> {
    let seq = after;
    let connected = false;
    let failures = 0;
    while (!(signal?.aborted ?? false)) {
      try {
        for await (const frame of this.connection(id, seq, signal)) {
          connected = true;
          failures = 0;
          if (frame.event !== 'state') {
            seq = frame.seq;
          }
          yield frame;
        }
      } catch (error) {
        failures += 1;
        const again =
          error instanceof GeniroError &&
          error.passes &&
          failures < (connected ? RECONNECT_TRIES : TRIES);
        if (!again && !(signal?.aborted ?? false)) {
          throw error;
        }
      }
      await sleep(pauseAfter(failures), undefined, { signal }).catch(
        () => undefined,
      );
    }
  }

  send(
    id: string,
    message: string,
    { idempotencyKey = crypto.randomUUID(), signal }: RepeatOptions = {},
  ): Promise<Sent> {
    return this.json('POST', `${chatPath(id)}/messages`, {
      body: { message },
      idempotencyKey,
      signal,
    });
  }

  answer(
    id: string,
    question: string,
    answer: Answer,
    { signal }: CallOptions = {},
  ): Promise<{ status: ChatStatus }> {
    return this.json('POST', `${chatPath(id)}/answers`, {
      body: { question, ...answer },
      signal,
    });
  }

  /** `stopped` is false when nothing was running. */
  stop(
    id: string,
    { signal }: CallOptions = {},
  ): Promise<{ stopped: boolean }> {
    // Never repeated by itself: the second answer would say that nothing ran.
    return this.json('POST', `${chatPath(id)}/stop`, {
      tries: 1,
      signal,
    });
  }

  private async *connection(
    id: string,
    after: number,
    signal: AbortSignal | undefined,
  ): AsyncGenerator<ChatFrame> {
    const silent = new AbortController();
    const watch = setTimeout(() => silent.abort(), SILENCE_MS);
    try {
      const response = await this.fetch('GET', `${chatPath(id)}/events`, {
        query: { after },
        signal: AbortSignal.any([
          silent.signal,
          ...(signal === undefined ? [] : [signal]),
        ]),
      });
      try {
        for await (const frame of framesOf(response.body ?? emptyBody())) {
          watch.refresh();
          if (frame !== null) {
            yield frame;
          }
        }
      } catch (error) {
        throw this.unreachable(error);
      }
    } finally {
      clearTimeout(watch);
      silent.abort();
    }
  }

  private async json<T>(
    method: string,
    path: string,
    { tries = TRIES, ...request }: Asked & { tries?: number } = {},
  ): Promise<T> {
    for (let failures = 1; ; failures += 1) {
      try {
        const response = await this.fetch(method, path, request);
        return (await response.json().catch((error: unknown) => {
          throw this.unreachable(error);
        })) as T;
      } catch (error) {
        request.signal?.throwIfAborted();
        if (
          !(error instanceof GeniroError && error.passes) ||
          failures >= tries
        ) {
          throw error;
        }
      }
      await sleep(pauseAfter(failures), undefined, { signal: request.signal });
    }
  }

  private async fetch(
    method: string,
    path: string,
    { query = {}, body, idempotencyKey, signal }: Asked,
  ): Promise<Response> {
    const url = new URL(`api/v1/${path}`, this.base);
    for (const [name, value] of Object.entries(query)) {
      if (value !== undefined) {
        url.searchParams.set(name, String(value));
      }
    }
    const response = await fetch(url, {
      method,
      headers: {
        authorization: `Bearer ${this.key}`,
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        ...(idempotencyKey === undefined
          ? {}
          : { 'idempotency-key': idempotencyKey }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      ...(signal === undefined ? {} : { signal }),
      redirect: 'manual',
    }).catch((error: unknown) => {
      throw this.unreachable(error);
    });
    if (!response.ok) {
      throw await this.refusal(response);
    }
    return response;
  }

  private async refusal(response: Response): Promise<GeniroError> {
    const body = (await response.json().catch(() => null)) as {
      error?: { code?: unknown; message?: unknown };
    } | null;
    const { code, message } = body?.error ?? {};
    return typeof code === 'string' && typeof message === 'string'
      ? new GeniroError(response.status, code, message)
      : new GeniroError(
          response.status,
          'NOT_GENIRO',
          `${this.base.origin} answered ${response.status}, and not as Geniro does`,
        );
  }

  private unreachable(cause: unknown): GeniroError {
    return new GeniroError(
      0,
      'UNREACHABLE',
      `Geniro does not answer at ${this.base.origin}`,
      { cause },
    );
  }
}

interface Asked {
  query?: Record<string, string | number | undefined>;
  body?: unknown;
  idempotencyKey?: string;
  signal?: AbortSignal | undefined;
}

function chatPath(id: string): string {
  return `chats/${encodeURIComponent(id)}`;
}

function pauseAfter(failures: number): number {
  return Math.min(
    FIRST_PAUSE_MS * 2 ** Math.max(0, failures - 1),
    LONGEST_PAUSE_MS,
  );
}

async function* emptyBody(): AsyncGenerator<Uint8Array> {}

/** An address the key may go to: over plain http anyone on the way could read it. */
function addressOf(url: string): URL {
  const address = URL.parse(url.endsWith('/') ? url : `${url}/`);
  if (address === null || !['http:', 'https:'].includes(address.protocol)) {
    throw new GeniroError(
      400,
      'BAD_ADDRESS',
      `${url} is not an address. Write it with https://, or http:// for this machine`,
    );
  }
  if (address.protocol === 'http:' && !LOOPBACK.includes(address.hostname)) {
    throw new GeniroError(
      400,
      'BAD_ADDRESS',
      `${address.origin} would carry the key in the open. Use https, or an SSH tunnel`,
    );
  }
  return address;
}
