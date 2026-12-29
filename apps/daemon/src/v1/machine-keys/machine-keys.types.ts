import { z } from 'zod';

/** An SSH key of Geniro's own: 32 bytes, base64url. */
export const MACHINE_KEY_SECRET = /^[A-Za-z0-9_-]{43}$/;
/** The first half of the SHA-256 of the public key, so both ends name a key alike without keeping a list. */
export const MACHINE_KEY_ID = /^[0-9a-f]{16}$/;

export const MachineKeyIdSchema = z.string().regex(MACHINE_KEY_ID);

/** A key made for one machine. What signs with it is never in an answer. */
export const MachineKeySchema = z.object({
  id: MachineKeyIdSchema,
  publicKey: z.string().describe('As a line of authorized_keys names it'),
});
export type MachineKey = z.infer<typeof MachineKeySchema>;

export const MachineKeyLoadSchema = z.object({
  key: z.union([
    z.strictObject({ id: MachineKeyIdSchema }),
    z.strictObject({
      once: z
        .string()
        .regex(MACHINE_KEY_SECRET)
        .describe('A key that is kept nowhere: the one of a connection line'),
    }),
  ]),
});
export type MachineKeyLoad = z.infer<typeof MachineKeyLoadSchema>;

/** An ssh-agent of this daemon's own that holds one key for one connection to be made. */
export const MachineKeyAgentSchema = z.object({
  id: z.uuid(),
  socket: z.string().describe('Where `ssh` finds it'),
});
export type MachineKeyAgent = z.infer<typeof MachineKeyAgentSchema>;

export const MACHINE_SECRETS_PLACE = Symbol('MACHINE_SECRETS_PLACE');
export const MACHINE_KEY_AGENTS = Symbol('MACHINE_KEY_AGENTS');
export interface HeldKey {
  socket: string;
  end: () => void;
}
/** Starts an agent that holds this OpenSSH private key; null when it could not. */
export type KeyAgentStarter = (privateKey: string) => Promise<HeldKey | null>;
