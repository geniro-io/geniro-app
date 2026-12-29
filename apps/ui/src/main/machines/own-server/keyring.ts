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

/** TWIN: `MachineKeyAgentSchema` there. */
const agentSchema = z.object({
  id: z.uuid(),
  socket: z.string().regex(/^\/[^"\n]+$/),
});

/** TWIN: `MAIN_TOKEN_HEADER` in `apps/daemon/src/auth/main-only.guard.ts`. */
const MAIN_TOKEN_HEADER = 'x-geniro-main';

/** A key kept in the Keychain, by its name, or one that is kept nowhere. */
export type KeyToLoad = { id: string } | { once: string };

export interface HeldKey {
  socket: string;
  end: () => void;
}

/** Geniro's own SSH keys. The daemon keeps them; what signs never comes here. */
export interface Keyring {
  create: (signal: AbortSignal) => Promise<MachineKey>;
  /** An ssh-agent of the daemon's that holds the key until `end`, and for a minute or two at most. */
  hold: (key: KeyToLoad, signal: AbortSignal) => Promise<HeldKey>;
  /** A key already gone is a success. */
  delete: (id: string) => Promise<void>;
}

/** A launch reaches for the machines before its daemon is up. */
const DAEMON_WAIT_MS = 20_000;
const ASK_AGAIN_MS = 250;

const KEYS = '/v1/machines/keys';

/** The daemon as main alone may ask it. */
export interface MainAccess {
  getHandle: () => DaemonHandle | null;
  mainToken: () => string | null;
}

export function daemonKeyring(access: MainAccess): Keyring {
  const ask = async (
    method: 'POST' | 'DELETE',
    path: string,
    { body, signal }: { body?: unknown; signal?: AbortSignal } = {},
  ): Promise<unknown> => {
    for (let waited = 0; ; waited += ASK_AGAIN_MS) {
      const handle = access.getHandle();
      const token = access.mainToken();
      if (handle !== null && token !== null) {
        return askDaemon(handle, method, `${KEYS}${path}`, body, {
          [MAIN_TOKEN_HEADER]: token,
        });
      }
      if (waited >= DAEMON_WAIT_MS) {
        throw new MachineError('Geniro is still starting. Try again.');
      }
      await sleep(ASK_AGAIN_MS, undefined, { signal });
    }
  };
  return {
    create: async (signal) =>
      keySchema.parse(await ask('POST', '', { signal })),
    hold: async (key, signal) => {
      const { id, socket } = agentSchema.parse(
        await ask('POST', '/agents', { body: { key }, signal }),
      );
      return {
        socket,
        end: () => void ask('DELETE', `/agents/${id}`).catch(() => undefined),
      };
    },
    delete: async (id) => {
      await ask('DELETE', `/${id}`);
    },
  };
}
