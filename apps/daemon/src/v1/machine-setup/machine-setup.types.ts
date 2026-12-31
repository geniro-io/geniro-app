import { z } from 'zod';

import { AgentKindSchema } from '../runs/runs.types';

export const SetupRowStateSchema = z
  .enum(['waiting', 'working', 'done', 'needs-you', 'failed', 'optional'])
  .describe('`optional`: not there, and not used on this Mac either')
  .meta({ id: 'SetupRowState' });
export type SetupRowState = z.infer<typeof SetupRowStateSchema>;

export const SetupActionSchema = z
  .object({
    kind: z
      .enum(['grant', 'sign-in', 'retry', 'cancel'])
      .describe(
        '`grant`: sign in on this Mac, for every machine. `sign-in`: on this machine alone, through the browser of this Mac. `retry`: the step again. `cancel`: stop waiting for the browser',
      ),
    label: z.string(),
  })
  .meta({ id: 'SetupAction' });
export type SetupAction = z.infer<typeof SetupActionSchema>;

/** One thing a machine needs before a chat there is like one here. */
export const SetupRowSchema = z
  .object({
    id: z.string(),
    title: z.string(),
    state: SetupRowStateSchema,
    note: z.string().nullable().describe('Why it stands so, in a sentence'),
    stays: z
      .array(z.string())
      .describe('What of it stays on this Mac, each with why'),
    fix: z.string().nullable().describe('A command for the user to run'),
    page: z
      .string()
      .nullable()
      .describe(
        'Leads to the sign-in page, while the browser of this Mac is waited for',
      ),
    asksCode: z
      .boolean()
      .describe('A code the sign-in page may show is taken now'),
    actions: z.array(SetupActionSchema),
  })
  .meta({ id: 'SetupRow' });
export type SetupRow = z.infer<typeof SetupRowSchema>;

export const MachineSetupStateSchema = z
  .object({
    machineId: z.string(),
    running: z.boolean(),
    rows: z.array(SetupRowSchema),
  })
  .meta({ id: 'MachineSetupState' });
export type MachineSetupState = z.infer<typeof MachineSetupStateSchema>;

export const SignInVendorSchema = z
  .object({
    id: z.string(),
    account: z.string().describe('What it signs in to'),
    vendor: z.string(),
    endUrl: z.string().nullable(),
    endWhere: z
      .string()
      .describe('Where it is ended by hand, when no address is known'),
  })
  .meta({ id: 'SignInVendor' });

export const MachineSetupsSchema = z.object({
  machines: z.array(MachineSetupStateSchema),
  vendors: z.array(SignInVendorSchema).describe('Of every shared sign-in'),
});
export type MachineSetups = z.infer<typeof MachineSetupsSchema>;

export const SetupPressSchema = z.object({
  row: z.string().min(1).max(60),
  kind: SetupActionSchema.shape.kind,
});
/** The code the sign-in page showed. */
export const SetupCodeSchema = z.object({
  row: SetupPressSchema.shape.row,
  code: z.string().trim().min(1).max(4_000),
});
export type SetupCode = z.infer<typeof SetupCodeSchema>;
export type SetupPress = z.infer<typeof SetupPressSchema>;

/** What a machine says of the sign-ins there. TWIN of itself: both ends run this code. */
export const LoginsThereSchema = z.object({
  term: z
    .string()
    .describe('Said back with a sign-in: one given in an earlier term is late'),
  agents: z.array(AgentKindSchema).describe('CLIs installed there'),
  logins: z.array(
    z.object({
      id: z.string(),
      standing: z.enum(['missing', 'held', 'refused', 'own', 'ended']),
      mark: z.string().nullable(),
      from: z
        .string()
        .nullable()
        .describe(
          'The Geniro whose sign-in it holds; null once that one has nothing here',
        ),
      blocked: z
        .object({ reason: z.string(), fix: z.string().nullable() })
        .nullable(),
    }),
  ),
});
export type LoginsThere = z.infer<typeof LoginsThereSchema>;

export const OwnerClockSchema = z.object({
  timeZone: z
    .string()
    .max(100)
    .refine((zone) => {
      try {
        new Intl.DateTimeFormat('en-US', { timeZone: zone });
        return true;
      } catch {
        return false;
      }
    }, 'not a time zone'),
  locale: z.string().max(100).nullable(),
});
export type OwnerClock = z.infer<typeof OwnerClockSchema>;

export const GivenLoginSchema = z.object({
  term: z.string().max(100),
  from: z.uuid().describe('The Geniro that gives it'),
  grant: z.unknown(),
});

export const UnendedSignInsSchema = z.object({
  signIns: z.array(
    SignInVendorSchema.extend({
      at: z.iso.datetime().describe('When it was erased there'),
    }),
  ),
});
export type UnendedSignInsThere = z.infer<typeof UnendedSignInsSchema>;

export const LoginsForgottenSchema = z.object({
  unconfirmed: z
    .array(z.string())
    .describe(
      'Ids of sign-ins erased there whose vendor did not confirm the end',
    ),
  left: z
    .array(z.string())
    .describe(
      'Sign-ins that could not be erased there; asking again tries again',
    ),
});
export type LoginsForgotten = z.infer<typeof LoginsForgottenSchema>;
