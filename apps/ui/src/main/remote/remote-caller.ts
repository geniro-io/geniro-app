import { AsyncLocalStorage } from 'node:async_hooks';

import type { RemoteCaller } from '../ipc-registry';

const callers = new AsyncLocalStorage<RemoteCaller>();

/** Runs a channel's handler for a request of the gateway. */
export function asRemoteCaller<T>(caller: RemoteCaller, run: () => T): T {
  return callers.run(caller, run);
}

/** Whether a device paired with a code asked for what is being done now, for a handler that passes the request on to another machine. */
export function isGuestAsking(): boolean {
  return callers.getStore()?.owner === false;
}
