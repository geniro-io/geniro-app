import { request } from 'node:http';

import { z } from 'zod';

import {
  REMOTE_CSRF_HEADER,
  REMOTE_ROUTE_BRIDGE,
  REMOTE_SESSION_COOKIE,
} from '../../shared/remote';
import { asksForGuest } from '../remote/daemon-proxy';

/** As long as one read of a large repository may take. */
const TIMEOUT_MS = 60_000;
const MAX_ANSWER_BYTES = 64 * 1024 * 1024;

const answerSchema = z.object({
  value: z.unknown().optional(),
  error: z.string().optional(),
  refusal: z.object({ reason: z.string() }).optional(),
});

/** No answer came: the machine is off, asleep or out of reach, and may answer later. */
export class MachineSilentError extends Error {}

/** A channel of another Geniro's main process, asked through its gateway as its owner, or with a paired device's rights when one asked. */
export async function callBridge(
  { port, session }: { port: number; session: string },
  channel: string,
  args: readonly unknown[],
  { guest, timeoutMs = TIMEOUT_MS }: { guest: boolean; timeoutMs?: number },
): Promise<unknown> {
  const { status, text } = await post(
    port,
    {
      'content-type': 'application/json',
      cookie: `${REMOTE_SESSION_COOKIE}=${session}`,
      [REMOTE_CSRF_HEADER]: '1',
      ...(guest ? asksForGuest() : {}),
    },
    JSON.stringify({ channel, args }),
    timeoutMs,
  );
  const said = answerSchema.safeParse(parsed(text)).data;
  const problem = said?.error ?? said?.refusal?.reason;
  if (status !== 200 || said === undefined || problem !== undefined) {
    throw new Error(problem ?? `it answered with ${status}`);
  }
  return said.value;
}

/** Not `fetch`, which waits five minutes for an answer at most: a clone there may take longer. */
function post(
  port: number,
  headers: Record<string, string>,
  body: string,
  timeoutMs: number,
): Promise<{ status: number; text: string }> {
  return new Promise((resolve, reject) => {
    const lost = (error?: Error): void =>
      reject(new MachineSilentError('it stopped answering', { cause: error }));
    const asked = request(
      {
        host: '127.0.0.1',
        port,
        path: REMOTE_ROUTE_BRIDGE,
        method: 'POST',
        agent: false,
        signal: AbortSignal.timeout(timeoutMs),
        headers: { ...headers, 'content-length': Buffer.byteLength(body) },
      },
      (answer) => {
        const chunks: Buffer[] = [];
        let size = 0;
        answer.on('data', (chunk: Buffer) => {
          size += chunk.length;
          if (size > MAX_ANSWER_BYTES) {
            answer.destroy();
            return;
          }
          chunks.push(chunk);
        });
        answer.on('error', lost);
        answer.on('close', () => {
          if (answer.complete) {
            resolve({
              status: answer.statusCode ?? 0,
              text: Buffer.concat(chunks).toString('utf8'),
            });
          } else {
            lost();
          }
        });
      },
    );
    asked.on('error', lost);
    asked.end(body);
  });
}

function parsed(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
