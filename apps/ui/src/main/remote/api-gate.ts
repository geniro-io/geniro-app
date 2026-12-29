import type { IncomingMessage, ServerResponse } from 'node:http';

import type { AccessKeyInfo } from '../../shared/access-keys';
import type { DaemonHandle } from '../../shared/contracts';
import type { RunSnapshot } from '../task-run-start';
import type { AccessKeys } from './access-keys';
import { ACCESS_KEY_HEADER, proxyHttp } from './daemon-proxy';

export const API_PREFIX = '/api/';
/** Whether this Geniro is ready, asked by any monitor without a key. */
const HEALTH = '/health/check';
const CHATS = '/api/v1/chats';
const FOLDER_ROUTE = '/v1/external-chats/folder';

/** A message of 100 000 characters, each escaped, and room for the rest. */
const START_BODY_MAX_BYTES = 1024 * 1024;
const FOLDER_TIMEOUT_MS = 30_000;

export interface ApiGateOptions {
  keys: AccessKeys;
  /** A daemon to ask, started first when it left for want of clients. */
  daemon: () => Promise<DaemonHandle>;
  /** What a run started on this machine takes with it: the user's run settings and the folder's git stamp. */
  snapshot: (folder: string) => Promise<RunSnapshot>;
  /** Without a folder to stamp. */
  settings: () => RunSnapshot;
}

/**
 * The door of a program with an access key: it opens `/api/v1` and nothing
 * else of this Geniro. The daemon learns which key it was, never the key, and
 * no answer carries the daemon's own token.
 */
export class ApiGate {
  /** What each key holds open, so a revoke ends a stream that would outlive it. */
  private readonly open = new Map<string, Set<ServerResponse>>();

  constructor(private readonly options: ApiGateOptions) {}

  async handle(
    req: IncomingMessage,
    res: ServerResponse,
    url: URL,
  ): Promise<void> {
    if (url.pathname === HEALTH) {
      await this.health(req, res);
      return;
    }
    const key = this.keyOf(req);
    if (key === null) {
      refuse(
        res,
        401,
        'UNAUTHORIZED',
        'The access key is missing or not valid',
      );
      return;
    }
    if (!url.pathname.startsWith('/api/v1/')) {
      refuse(res, 404, 'NOT_FOUND', 'There is no such address');
      return;
    }
    this.hold(key.id, res);
    try {
      const body =
        req.method === 'POST' && url.pathname === CHATS
          ? await this.startBody(req, key)
          : undefined;
      const daemon = await this.options.daemon();
      if (res.destroyed) {
        return;
      }
      proxyHttp(req, res, daemon, {
        path: `${url.pathname}${url.search}`,
        headers: { [ACCESS_KEY_HEADER]: headerOf(key) },
        body,
        failure: errorBody('UNAVAILABLE', 'Geniro did not answer. Try again'),
      });
    } catch (error) {
      if (error instanceof ApiRefusal) {
        refuse(res, error.status, error.code, error.message);
        return;
      }
      refuse(res, 503, 'UNAVAILABLE', 'Geniro could not start. Try again');
    }
  }

  /** Whether a path is this door's to answer, a refusal of its host included. */
  static owns({ pathname }: URL): boolean {
    return pathname.startsWith(API_PREFIX) || pathname === HEALTH;
  }

  /** Ends everything this key has open: a stream is let in once, when it begins. */
  close(keyId: string): void {
    for (const res of this.open.get(keyId) ?? []) {
      res.destroy();
    }
  }

  /** The daemon's own word, so a monitor sees it fail when the daemon does. */
  private async health(
    req: IncomingMessage,
    res: ServerResponse,
  ): Promise<void> {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      refuse(res, 404, 'NOT_FOUND', 'There is no such address');
      return;
    }
    const daemon = await this.options.daemon().catch(() => null);
    if (daemon === null) {
      refuse(res, 503, 'UNAVAILABLE', 'Geniro could not start. Try again');
      return;
    }
    proxyHttp(req, res, daemon, {
      path: HEALTH,
      withToken: false,
      failure: errorBody('UNAVAILABLE', 'Geniro did not answer. Try again'),
    });
  }

  private keyOf(req: IncomingMessage): AccessKeyInfo | null {
    const [, secret] =
      /^Bearer +(\S+)$/i.exec(req.headers.authorization ?? '') ?? [];
    return secret === undefined ? null : this.options.keys.use(secret);
  }

  private hold(keyId: string, res: ServerResponse): void {
    const held = this.open.get(keyId) ?? new Set();
    this.open.set(keyId, held.add(res));
    res.once('close', () => {
      held.delete(res);
      if (held.size === 0) {
        this.open.delete(keyId);
      }
    });
  }

  /**
   * A new chat takes what only this process knows: the user's own run settings
   * and what its folder has checked out. The daemon names the folder, since it
   * is the project's and never the program's to choose.
   */
  private async startBody(
    req: IncomingMessage,
    key: AccessKeyInfo,
  ): Promise<string> {
    const asked = await readJson(req);
    if (asked === null || 'context' in asked) {
      throw new ApiRefusal(
        400,
        'INVALID_REQUEST',
        asked === null
          ? 'Send a JSON object of at most 1 MB'
          : 'Unrecognized key: "context"',
      );
    }
    const folder = await this.folderFor(req, key, asked);
    return JSON.stringify({
      ...asked,
      context:
        folder === null
          ? this.options.settings()
          : await this.options.snapshot(folder),
    });
  }

  /** Null where there is nothing to stamp: a chat already started, or a request the start itself refuses. */
  private async folderFor(
    req: IncomingMessage,
    key: AccessKeyInfo,
    asked: Record<string, unknown>,
  ): Promise<string | null> {
    const number = req.headers['idempotency-key'];
    if (typeof number !== 'string') {
      return null;
    }
    const { host, port, token } = await this.options.daemon();
    const response = await fetch(`http://${host}:${port}${FOLDER_ROUTE}`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${token}`,
        'content-type': 'application/json',
        'idempotency-key': number,
        [ACCESS_KEY_HEADER]: headerOf(key),
      },
      body: JSON.stringify(asked),
      signal: AbortSignal.timeout(FOLDER_TIMEOUT_MS),
    });
    if (!response.ok) {
      await response.body?.cancel();
      return null;
    }
    return ((await response.json()) as { folder: string | null }).folder;
  }
}

class ApiRefusal extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export function refuse(
  res: ServerResponse,
  status: number,
  code: string,
  message: string,
): void {
  if (res.headersSent) {
    res.destroy();
    return;
  }
  res.writeHead(status, {
    'content-type': 'application/json',
    'cache-control': 'no-store',
    ...(status === 401 ? { 'www-authenticate': 'Bearer' } : {}),
  });
  res.end(errorBody(code, message));
}

function errorBody(code: string, message: string): string {
  return JSON.stringify({ error: { code, message } });
}

/** TWIN PARSER: `apps/daemon/src/v1/external-api/utils/access-key.ts` reads it. */
function headerOf({ id, name, right }: AccessKeyInfo): string {
  return Buffer.from(JSON.stringify({ id, name, right })).toString('base64url');
}

async function readJson(
  req: IncomingMessage,
): Promise<Record<string, unknown> | null> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > START_BODY_MAX_BYTES) {
      return null;
    }
    chunks.push(chunk);
  }
  try {
    const parsed: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    return typeof parsed === 'object' &&
      parsed !== null &&
      !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}
