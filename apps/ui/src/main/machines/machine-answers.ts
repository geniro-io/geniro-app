import { z } from 'zod';

import {
  MACHINE_ARCHIVES,
  type MachineIdentity,
  type MachinePairing,
} from '../../shared/machines';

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
  /** Null for a machine no archive is made for, so no command is offered. */
  arch: z.enum(MACHINE_ARCHIVES).nullable().catch(null),
  problem: z.string().max(1_000).nullable(),
});
export type MachineStatusAnswer = z.infer<typeof statusSchema>;

const pairingSchema = identitySchema.extend({
  port: portSchema,
  sessionToken: z.string().regex(/^[A-Za-z0-9_-]{20,200}$/),
}) satisfies z.ZodType<MachinePairing>;

const sessionSchema = z.object({ paired: z.boolean() });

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
export const readSession = reading(sessionSchema);
