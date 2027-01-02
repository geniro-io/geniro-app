import { z } from 'zod';

import type { MachineIdentity, MachinePairing } from '../../shared/machines';
import { serverUpdateSchema } from '../../shared/server-update';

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

const sessionSchema = z.object({
  paired: z.boolean(),
  owner: z.boolean().optional(),
});

const titlesSchema = z.array(z.string().max(100)).max(50);
/** A sign-in's name as `MachineLogin.id` gives it. */
export const signInIdSchema = z.string().regex(/^[a-z][a-z-]{1,30}$/);
const signInIdsSchema = z.array(signInIdSchema).max(50);

/** TWIN: `LoginsForgottenSchema` in `apps/daemon/src/v1/machine-setup/machine-setup.types.ts`. */
const forgottenSchema = z.object({
  unconfirmed: signInIdsSchema,
  left: titlesSchema,
});

/** TWIN: `UnendedSignInsSchema` there. */
const unendedSchema = z.object({
  signIns: z.array(
    z.object({
      id: signInIdSchema,
      account: z.string().max(100),
      vendor: z.string().max(100),
      endUrl: z.string().max(300).nullable(),
      endWhere: z.string().max(300),
      at: z.iso.datetime(),
    }),
  ),
});
/** A sign-in erased on a server whose vendor did not confirm that it ended. */
export type ServerUnendedSignIn = z.infer<
  typeof unendedSchema
>['signIns'][number];

/** TWIN: `SyncErasedSchema` in `apps/daemon/src/v1/machine-sync/machine-sync.types.ts`. */
const erasedSchema = z.object({
  unreturned: titlesSchema,
  left: z.array(z.string().max(4_000)).max(50),
});

/** TWIN: `RemovedMac` in `apps/ui/src/server/connect/joining.ts`. */
const removedSchema = z.object({
  was: z.boolean(),
  signIns: z.object({
    left: z.array(z.string().max(4_000)).max(50),
    unconfirmed: signInIdsSchema,
    unreturned: titlesSchema,
    othersRemain: z.boolean(),
    problem: z.string().max(1_000).nullable(),
  }),
});
/** What the server says of the sign-ins the Macs gave it, after taking one Mac out. */
export type ServerSignIns = z.infer<typeof removedSchema>['signIns'];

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
export const readUpdate = reading(serverUpdateSchema);
export const readStatus = reading(statusSchema);
export const readPairing = reading(pairingSchema);
export const readAccepted = reading(acceptedSchema);
export const readSession = reading(sessionSchema);

export const readRemoved = reading(removedSchema);

/** Of a server's own daemon. */
export const readUnended = (answer: unknown): ServerUnendedSignIn[] =>
  unendedSchema.parse(answer).signIns;

/** Of a server's own daemon, which erased the sign-ins it was given. */
export const readForgotten = (
  answer: unknown,
): z.infer<typeof forgottenSchema> => forgottenSchema.parse(answer);

/** TWIN: `HandoffTargetSchema` in `apps/daemon/src/v1/handoff/handoff.types.ts`, of what `geniro continue` runs. */
const launchSchema = z.object({
  command: z.string().min(1).nullable(),
  args: z.array(z.string()),
  cwd: z.string().nullable(),
  env: z.record(z.string(), z.string()),
  unavailableReason: z.string().nullable(),
});
export type ConversationLaunch = z.infer<typeof launchSchema>;

/** Of a server's own daemon. */
export const readLaunch = (answer: unknown): ConversationLaunch =>
  launchSchema.parse(answer);

/** Of a server's own daemon, which erased what a Mac shared with its chats there. */
export const readErased = (answer: unknown): z.infer<typeof erasedSchema> =>
  erasedSchema.parse(answer);
