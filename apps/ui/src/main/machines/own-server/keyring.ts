import { setTimeout as sleep } from 'node:timers/promises';

import { z } from 'zod';

import type { DaemonHandle } from '../../../shared/contracts';
import { askDaemon } from '../../machine-chats/daemon-json';
import { MachineError } from '../machine-way';

/** TWIN: `MachineKeySchema` in `apps/daemon/src/v1/machine-keys/machine-keys.types.ts`. */
const keySchema = z.object({
  id: z.string().regex(/^[0-9a-f]{16}$/),
  publicKey: z.string().regex(/^ssh-ed25519 [A-Za-z0-9+/=]{68}$/),
});
export type MachineKey = z.infer<typeof keySchema>;

/** A key kept in the Keychain, by its name, or one that is kept nowhere. */
export type KeyToLoad = { id: string } | { once: string };

/** Geniro's own SSH keys. The daemon keeps them; what signs never comes here. */
export interface Keyring {
  create: (signal: AbortSignal) => Promise<MachineKey>;
  /** Puts a key into the ssh-agent that listens on `socket`. */
  load: (socket: string, key: KeyToLoad, signal: AbortSignal) => Promise<void>;
  /** A key already gone is a success. */
  delete: (id: string) => Promise<void>;
}

/** A launch reaches for the machines before its daemon is up. */
const DAEMON_WAIT_MS = 20_000;
const ASK_AGAIN_MS = 250;

const KEYS = '/v1/machines/keys';

export function daemonKeyring(handle: () => DaemonHandle | null): Keyring {
  const daemon = async (signal?: AbortSignal): Promise<DaemonHandle> => {
    for (let waited = 0; ; waited += ASK_AGAIN_MS) {
      const running = handle();
      if (running !== null) {
        return running;
      }
      if (waited >= DAEMON_WAIT_MS) {
        throw new MachineError('Geniro is still starting. Try again.');
      }
      await sleep(ASK_AGAIN_MS, undefined, { signal });
    }
  };
  return {
    create: async (signal) =>
      keySchema.parse(await askDaemon(await daemon(signal), 'POST', KEYS)),
    load: async (socket, key, signal) => {
      await askDaemon(await daemon(signal), 'POST', `${KEYS}/load`, {
        socket,
        key,
      });
    },
    delete: async (id) => {
      await askDaemon(await daemon(), 'DELETE', `${KEYS}/${id}`);
    },
  };
}
