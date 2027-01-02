import type { DaemonHandle } from '../../shared/contracts';

const TIMEOUT_MS = 30_000;

/** TWIN: `MAIN_TOKEN_HEADER` in `apps/daemon/src/auth/main-only.guard.ts`. */
export const MAIN_TOKEN_HEADER = 'x-geniro-main';

/** The daemon's JSON answer; throws its own words when it refused. */
export async function askDaemon(
  handle: DaemonHandle,
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  path: string,
  body?: unknown,
  headers: Record<string, string> = {},
): Promise<unknown> {
  const response = await fetch(`http://${handle.host}:${handle.port}${path}`, {
    method,
    headers: {
      ...headers,
      authorization: `Bearer ${handle.token}`,
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const said = (await response.json().catch(() => null)) as {
    message?: unknown;
  } | null;
  if (!response.ok) {
    throw new Error(
      typeof said?.message === 'string'
        ? said.message
        : `the daemon answered ${response.status}`,
    );
  }
  return said;
}
