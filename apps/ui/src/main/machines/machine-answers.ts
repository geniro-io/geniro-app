import { z } from 'zod';

import type { MachineIdentity, MachinePairing } from '../../shared/machines';

/** Everything another machine says is checked here: its text never becomes a command, a file name or a header. */
const identitySchema = z.object({
  geniroId: z.string().min(1).max(200),
  protocol: z.number().int(),
  version: z.string().min(1).max(100),
  needsGitIdentity: z.boolean().optional(),
}) satisfies z.ZodType<MachineIdentity>;

const portSchema = z.number().int().min(1).max(65_535);

const statusSchema = z.object({
  identity: identitySchema.nullable(),
  port: portSchema,
  hostName: z.string().max(300),
  problem: z.string().max(1_000).nullable(),
});
export type MachineStatusAnswer = z.infer<typeof statusSchema>;

const pairingSchema = identitySchema.extend({
  port: portSchema,
  sessionToken: z.string().regex(/^[A-Za-z0-9_-]{20,200}$/),
}) satisfies z.ZodType<MachinePairing>;

const acceptedSchema = z.object({ accepted: z.literal(true) });

const sessionSchema = z.object({ paired: z.boolean() });

/** TWIN: `LoginsForgottenSchema` in `apps/daemon/src/v1/machine-setup/machine-setup.types.ts`. */
const forgottenSchema = z.object({
  unconfirmed: z.array(z.string().max(100)).max(50),
  left: z.array(z.string().max(100)).max(50),
});
export type SignInsForgotten = z.infer<typeof forgottenSchema>;

/** The machine answered, and not in the words this app reads. */
export class UnreadableAnswerError extends Error {
  constructor() {
    super('The Geniro there gave an answer this app does not understand.');
  }
}

function reading<T>(schema: z.ZodType<T>): (text: string) => T {
  return (text) => {
    try {
      return schema.parse(JSON.parse(text));
    } catch {
      throw new UnreadableAnswerError();
    }
  };
}

export const readIdentity = reading(identitySchema);
export const readStatus = reading(statusSchema);
export const readPairing = reading(pairingSchema);
export const readAccepted = reading(acceptedSchema);
export const readSession = reading(sessionSchema);

/** Of the daemon here, which asked the machine to erase the sign-ins it was given. */
export const readForgotten = (answer: unknown): SignInsForgotten =>
  forgottenSchema.parse(answer);
