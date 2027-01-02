import { Agent, type IncomingMessage, request } from 'node:http';

import { Injectable } from '@nestjs/common';
import { BaseException, ConflictException } from '@packages/common';

import {
  REMOTE_VIA_HEADER,
  REMOTE_VIA_VALUE,
} from '../../../auth/remote-marker';
import { type OpenLink, unreachable } from './machine-links.service';

/** The cookie of a gateway's session. TWIN: `REMOTE_SESSION_COOKIE` in `apps/ui/src/shared/remote.ts`. */
const SESSION_COOKIE = 'geniro_remote';
/** Marks a call of the gateway's bridge. TWIN: `REMOTE_CSRF_HEADER` there. */
const CSRF_HEADER = 'x-geniro-remote';
/**
 * Asks the port of this Mac to say so when it has no way to the machine, and
 * marks that answer: nothing of the request left this Mac.
 * TWIN: `RELAY_HEADER` in `apps/ui/src/main/machines/machine-relay.ts`.
 */
const RELAY_HEADER = 'x-geniro-relay';
const BRIDGE_PATH = '/__geniro/bridge';
const TIMEOUT_MS = 35_000;
const MAX_JSON_BYTES = 64 * 1024 * 1024;

export interface MachineRequest {
  method: string;
  path: string;
  /** Sent as JSON. */
  body?: unknown;
  headers?: Record<string, string>;
  /** The request came from a device paired with this Mac, so the machine gives it that device's rights and not the owner's. */
  guest: boolean;
  timeoutMs?: number;
}

/** What the machine answered with an error of its own, kept as it said it. */
export class MachineRefusal extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

/** The request may have reached the machine, and no answer came: what it asked for may be done. */
export class MachineAnswerLost extends ConflictException {
  constructor(name: string) {
    super(
      'MACHINE_ANSWER_LOST',
      `${name} stopped answering before it said whether this was done`,
    );
  }
}

/** Asks another Geniro of the user's own, through the port Electron main opened to it. */
@Injectable()
export class MachineClient {
  private readonly agent = new Agent({ keepAlive: true, maxSockets: 16 });

  /** What lets a request in: the session of the owner's own device. */
  credentials({ session }: OpenLink): Record<string, string> {
    return { cookie: `${SESSION_COOKIE}=${session}`, [CSRF_HEADER]: '1' };
  }

  /** The machine's answer as it comes, whatever its status; the caller reads it to its end. */
  send(link: OpenLink, wanted: MachineRequest): Promise<IncomingMessage> {
    return new Promise((resolve, reject) => {
      const body =
        wanted.body === undefined ? null : JSON.stringify(wanted.body);
      const outgoing = request({
        host: '127.0.0.1',
        port: link.port,
        method: wanted.method,
        path: wanted.path,
        // A kept connection may be dead already, and only a read is safe to ask twice.
        agent: wanted.method === 'GET' ? this.agent : false,
        timeout: wanted.timeoutMs ?? TIMEOUT_MS,
        headers: {
          ...wanted.headers,
          ...this.credentials(link),
          [RELAY_HEADER]: '1',
          ...(wanted.guest ? { [REMOTE_VIA_HEADER]: REMOTE_VIA_VALUE } : {}),
          ...(body === null
            ? {}
            : {
                'content-type': 'application/json',
                'content-length': String(Buffer.byteLength(body)),
              }),
        },
      });
      outgoing.on('timeout', () =>
        outgoing.destroy(new Error('no answer in time')),
      );
      outgoing.on('error', () => {
        reject(
          wanted.method === 'GET'
            ? unreachable(link.name)
            : new MachineAnswerLost(link.name),
        );
      });
      outgoing.on('response', (answer) => {
        if (
          answer.headers[RELAY_HEADER] !== undefined ||
          answer.statusCode === 401
        ) {
          answer.resume();
          reject(unreachable(link.name));
          return;
        }
        if (answer.statusCode === 502) {
          answer.resume();
          reject(
            wanted.method === 'GET'
              ? unreachable(link.name)
              : new MachineAnswerLost(link.name),
          );
          return;
        }
        resolve(answer);
      });
      outgoing.end(body ?? undefined);
    });
  }

  async json(link: OpenLink, wanted: MachineRequest): Promise<unknown> {
    const answer = await this.send(link, wanted);
    if ((answer.statusCode ?? 500) >= 400) {
      throw await this.refusal(link, answer, wanted);
    }
    return parsed((await readWhole(answer, link, wanted)).toString('utf8'));
  }

  /** What an answer that is a refusal says. */
  async refusal(
    link: OpenLink,
    answer: IncomingMessage,
    wanted: MachineRequest,
  ): Promise<MachineRefusal> {
    const text = (await readWhole(answer, link, wanted)).toString('utf8');
    return refusalOf(answer.statusCode ?? 500, parsed(text));
  }

  /** A channel of the machine's own process, which holds its git. */
  async call(
    link: OpenLink,
    channel: string,
    args: readonly unknown[],
    { guest, timeoutMs }: { guest: boolean; timeoutMs?: number },
  ): Promise<unknown> {
    const said = (await this.json(link, {
      method: 'POST',
      path: BRIDGE_PATH,
      body: { channel, args },
      guest,
      ...(timeoutMs === undefined ? {} : { timeoutMs }),
    })) as {
      value?: unknown;
      error?: unknown;
      refusal?: { reason?: unknown };
    } | null;
    if (typeof said?.error === 'string') {
      throw new MachineRefusal(409, 'MACHINE_REFUSED', said.error);
    }
    if (said?.refusal !== undefined) {
      throw new MachineRefusal(
        403,
        'MACHINE_REFUSED',
        String(said.refusal.reason ?? 'refused'),
      );
    }
    return said?.value;
  }
}

/** The machine's refusal as this daemon's own answer. */
export function asHttp(refusal: MachineRefusal): BaseException {
  return new BaseException(refusal.code, refusal.status, {
    description: refusal.message,
  });
}

async function readWhole(
  answer: IncomingMessage,
  link: OpenLink,
  { method }: MachineRequest,
): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  try {
    for await (const chunk of answer) {
      size += (chunk as Buffer).length;
      if (size > MAX_JSON_BYTES) {
        answer.destroy();
        break;
      }
      chunks.push(chunk as Buffer);
    }
  } catch {
    throw method === 'GET'
      ? unreachable(link.name)
      : new MachineAnswerLost(link.name);
  }
  return Buffer.concat(chunks);
}

function parsed(text: string): unknown {
  try {
    return text === '' ? null : JSON.parse(text);
  } catch {
    return null;
  }
}

function refusalOf(status: number, said: unknown): MachineRefusal {
  const { code, message } = (said ?? {}) as {
    code?: unknown;
    message?: unknown;
  };
  return new MachineRefusal(
    status,
    typeof code === 'string' ? code : 'MACHINE_REFUSED',
    typeof message === 'string' ? message : `it answered with ${status}`,
  );
}
