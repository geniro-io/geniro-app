import { z } from 'zod';

import {
  REMOTE_CSRF_HEADER,
  REMOTE_ROUTE_BRIDGE,
  REMOTE_SESSION_COOKIE,
} from '../../shared/remote';
import { asksForGuest } from '../remote/daemon-proxy';

/** As long as one read of a large repository may take. */
const TIMEOUT_MS = 60_000;

const answerSchema = z.object({
  value: z.unknown().optional(),
  error: z.string().optional(),
  refusal: z.object({ reason: z.string() }).optional(),
});

/** A channel of another Geniro's main process, asked through its gateway as its owner, or with a paired device's rights when one asked. */
export async function callBridge(
  { port, session }: { port: number; session: string },
  channel: string,
  args: readonly unknown[],
  guest: boolean,
): Promise<unknown> {
  const response = await fetch(
    `http://127.0.0.1:${port}${REMOTE_ROUTE_BRIDGE}`,
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        cookie: `${REMOTE_SESSION_COOKIE}=${session}`,
        [REMOTE_CSRF_HEADER]: '1',
        ...(guest ? asksForGuest() : {}),
      },
      body: JSON.stringify({ channel, args }),
      redirect: 'error',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    },
  ).catch((error: unknown) => {
    throw new Error('it stopped answering', { cause: error });
  });
  const said = answerSchema.safeParse(
    await response.json().catch(() => null),
  ).data;
  const problem = said?.error ?? said?.refusal?.reason;
  if (!response.ok || said === undefined || problem !== undefined) {
    throw new Error(problem ?? `it answered with ${response.status}`);
  }
  return said.value;
}
