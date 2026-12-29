import { randomUUID, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';

import { z } from 'zod';

import { MAIN_TOKEN_HEADER } from '../machine-chats/daemon-json';
import { MachineSilentError } from '../machines/machine-bridge';
import { bringChat, forgetBrought, undoBring } from './code-bring';
import { type AskMachine, sendChat } from './code-send';
import { placeSchema } from './code-wire';
import { codeRoot } from './pieces';

const MAX_BODY_BYTES = 64 * 1024;

const runId = z.uuid();
const folder = z.string().min(1).max(4_000);
/** What a start answered; null for a chat whose start did not say. */
const checkout = z.string().max(200).nullable();

/** TWIN: `MachineCodeService` in `apps/daemon/src/v1/machine-chats/services/machine-code.service.ts` asks by these. */
const placeBody = z.strictObject({
  machineId: z.string().min(1).max(200),
  runId,
  folder,
  freshCopy: z.boolean(),
  again: placeSchema.nullable(),
});
const bringBody = z.strictObject({
  machineId: z.string().min(1).max(200),
  runId,
  folder,
  checkout,
  place: placeSchema,
});
const undoBody = z.strictObject({ runId, folder, checkout });
const forgetBody = z.strictObject({ runId });

export interface CodeDoorDeps {
  /** What the daemon shows to be let in; null while it starts. */
  token: () => string | null;
  machine: (machineId: string) => AskMachine;
  mayTake: (projectRoot: string) => boolean;
  log: (message: string) => void;
}

/**
 * Where this Mac's own daemon asks for what only this process does: git. It
 * listens on loopback, and takes nobody who cannot show the secret the two share.
 */
export class CodeDoor {
  private server: Server | null = null;
  private readonly turns = new Map<string, Promise<unknown>>();

  constructor(private readonly deps: CodeDoorDeps) {}

  async open(): Promise<void> {
    const server = createServer((req, res) => {
      void this.answer(req, res);
    });
    // A start sends a whole repository before it answers.
    server.requestTimeout = 0;
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    this.server = server;
  }

  close(): void {
    this.server?.close();
    this.server?.closeAllConnections();
    this.server = null;
  }

  port(): number | null {
    return (this.server?.address() as AddressInfo | null)?.port ?? null;
  }

  private async answer(
    req: IncomingMessage,
    res: ServerResponse,
  ): Promise<void> {
    const reply = (status: number, body: unknown): void => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(body));
    };
    if (!this.isDaemon(req)) {
      req.resume();
      reply(403, { message: 'not for you' });
      return;
    }
    try {
      reply(200, await this.route(req.url ?? '', await bodyOf(req)));
    } catch (error) {
      reply(error instanceof MachineSilentError ? 503 : 409, {
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }

  private isDaemon({ headers }: IncomingMessage): boolean {
    const wanted = this.deps.token();
    const shown = headers[MAIN_TOKEN_HEADER];
    return (
      wanted !== null &&
      typeof shown === 'string' &&
      shown.length === wanted.length &&
      timingSafeEqual(Buffer.from(shown), Buffer.from(wanted))
    );
  }

  private route(path: string, body: unknown): Promise<unknown> {
    switch (path) {
      case '/place': {
        const { machineId, ...asked } = placeBody.parse(body);
        return this.inTurn(asked.runId, () =>
          sendChat(asked, {
            ...this.deps,
            ask: this.deps.machine(machineId),
            macId: macId(),
          }),
        );
      }
      case '/bring': {
        const { machineId, ...asked } = bringBody.parse(body);
        return this.inTurn(asked.runId, () =>
          bringChat(asked, this.deps.machine(machineId)),
        );
      }
      case '/undo': {
        const asked = undoBody.parse(body);
        return this.inTurn(asked.runId, () => undoBring(asked));
      }
      case '/forget': {
        const asked = forgetBody.parse(body);
        return this.inTurn(asked.runId, async () => {
          await forgetBrought(asked.runId);
          return {};
        });
      }
      default:
        throw new Error('not found');
    }
  }

  /** One thing at a time with one chat's code, whichever window asked. */
  private inTurn<T>(id: string, action: () => Promise<T>): Promise<T> {
    const turn = (this.turns.get(id) ?? Promise.resolve()).then(action);
    const settled = turn.catch(() => undefined);
    this.turns.set(id, settled);
    void settled.then(() => {
      if (this.turns.get(id) === settled) {
        this.turns.delete(id);
      }
    });
    return turn;
  }
}

async function bodyOf(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY_BYTES) {
      throw new Error('too much was asked at once');
    }
    chunks.push(chunk as Buffer);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

/** Made once: it tells this Mac's folders from another's on a machine both use. */
function macId(): string {
  const path = join(codeRoot(), 'mac-id');
  if (existsSync(path)) {
    return readFileSync(path, 'utf8');
  }
  const id = randomUUID();
  mkdirSync(codeRoot(), { recursive: true, mode: 0o700 });
  writeFileSync(path, id, { mode: 0o600 });
  return id;
}
