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
  socket: z
    .string()
    .max(200)
    .regex(/^\/[^\0\n]+$/)
    .describe('The socket of the ssh-agent that is to hold it'),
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

export const MACHINE_SECRETS_PLACE = Symbol('MACHINE_SECRETS_PLACE');
export const MACHINE_KEY_LOADER = Symbol('MACHINE_KEY_LOADER');
/** Hands an OpenSSH private key to the ssh-agent behind `socket`; false when it did not take it. */
export type MachineKeyLoader = (
  socket: string,
  privateKey: string,
) => Promise<boolean>;
