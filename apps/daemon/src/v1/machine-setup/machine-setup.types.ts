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
    host: z
      .string()
      .optional()
      .describe('The one host of the code it signs in to, of several'),
  })
  .meta({ id: 'SetupAction' });
export type SetupAction = z.infer<typeof SetupActionSchema>;

export const SignInStandingSchema = z
  .enum([
    'waits',
    'absent',
    'off',
    'opening',
    'code',
    'browser',
    'unopened',
    'giving',
    'in',
    'ending',
    'ended',
  ])
  .describe(
    '`waits`: not looked at yet. `absent`: its CLI is not on the machine. `off`: nobody signed in, which asks nothing of the user. `opening`, `browser`, `unopened`: a press opens the page, waits for it, or found no browser to open. `code`: a one-time code waits to be typed on the page of its host. `giving`: this Mac hands over what it has. `ending`, `ended`: it was signed in, and the user is asked to go on or leave it',
  )
  .meta({ id: 'SignInStanding' });
export type SignInStanding = z.infer<typeof SignInStandingSchema>;

/** The page a sign-in ends on, as the CLI's vendor words it. */
export const SignInPageSchema = z
  .object({
    host: z.string(),
    asks: z.string(),
    press: z.string().describe('The button that lets the CLI in'),
  })
  .meta({ id: 'SignInPage' });
export type SignInPage = z.infer<typeof SignInPageSchema>;

/** A one-time code the user types on the page of a host of the code. */
export const SetupOneTimeCodeSchema = z
  .object({
    host: z.string(),
    code: z.string(),
    url: z.string(),
    minutes: z.number().int().describe('How long the host takes it'),
  })
  .meta({ id: 'SetupOneTimeCode' });
export type SetupOneTimeCode = z.infer<typeof SetupOneTimeCodeSchema>;

/** How one of several hosts a sign-in stands for is signed in to. */
export const SignInHostSchema = z
  .object({
    host: z.string(),
    state: z
      .enum(['in', 'code', 'ended', 'failed'])
      .describe(
        '`code`: it needs a one-time code typed for this machine. `ended`: it was signed in to',
      ),
    from: z
      .enum(['this-mac', 'other-mac', 'server'])
      .nullable()
      .describe(
        'Who signed it in; a sign-in of the `server` itself is never ended by Geniro',
      ),
    why: z.string().nullable(),
  })
  .meta({ id: 'SignInHost' });
export type SignInHost = z.infer<typeof SignInHostSchema>;

export const ChatSignInSchema = z
  .object({
    id: z.uuid(),
    runId: z.string(),
  })
  .describe('A sign-in begun in a chat, which ends it or gives it its code')
  .meta({ id: 'ChatSignIn' });
export type ChatSignIn = z.infer<typeof ChatSignInSchema>;

export const SetupSignInSchema = z
  .object({
    agent: AgentKindSchema.nullable().describe('Null for the host of the code'),
    standing: SignInStandingSchema,
    problem: z
      .string()
      .nullable()
      .describe('Why the last try came to nothing, until the next one'),
    everyServer: z.boolean().describe('One sign-in serves every machine'),
    from: z
      .enum(['this-mac', 'other-mac', 'server'])
      .nullable()
      .describe('Who signed it in; null while nobody did'),
    until: z.iso
      .datetime()
      .nullable()
      .describe(
        'When the wait for the browser is given up, or the sign-in ends',
      ),
    inChat: ChatSignInSchema.nullable().describe(
      'The one under way, when it was begun in a chat',
    ),
    page: SignInPageSchema.nullable(),
    code: SetupOneTimeCodeSchema.nullable(),
    hosts: z
      .array(SignInHostSchema)
      .describe('Empty for a sign-in to one place, which its title names'),
    brings: z
      .string()
      .nullable()
      .describe('What only a sign-in made on the machine itself has'),
  })
  .meta({ id: 'SetupSignIn' });
export type SetupSignIn = z.infer<typeof SetupSignInSchema>;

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
    signIn: SetupSignInSchema.nullable().describe(
      'Null for a step Geniro does by itself',
    ),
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

export const UnrevokedTokenSchema = z
  .object({
    id: z.string(),
    host: z.string(),
    name: z.string().describe('As the host lists it'),
    url: z.string(),
  })
  .meta({ id: 'UnrevokedToken' });

export const MachineSetupsSchema = z.object({
  machines: z.array(MachineSetupStateSchema),
  vendors: z.array(SignInVendorSchema).describe('Of every shared sign-in'),
  unrevoked: z
    .array(UnrevokedTokenSchema)
    .describe(
      'Made for a machine that no longer works by it, and its host did not confirm the end: tried again by itself',
    ),
});
export type MachineSetups = z.infer<typeof MachineSetupsSchema>;

export const SetupPressSchema = z.object({
  row: z.string().min(1).max(60),
  kind: z
    .enum([...SetupActionSchema.shape.kind.options, 'leave'])
    .describe('`leave`: stop asking the user for this sign-in'),
  host: z
    .string()
    .max(300)
    .optional()
    .describe('Of `sign-in`: the host its action named'),
});
/** The code the sign-in page showed. */
export const SetupCodeSchema = z.object({
  row: SetupPressSchema.shape.row,
  code: z.string().trim().min(1).max(4_000),
});
export type SetupCode = z.infer<typeof SetupCodeSchema>;

export const BeginChatSignInSchema = z.object({ agent: AgentKindSchema });
export type BeginChatSignIn = z.infer<typeof BeginChatSignInSchema>;
export const CancelChatSignInSchema = BeginChatSignInSchema.extend({
  id: ChatSignInSchema.shape.id,
});
export type CancelChatSignIn = z.infer<typeof CancelChatSignInSchema>;
export const ChatSignInCodeSchema = CancelChatSignInSchema.extend({
  code: SetupCodeSchema.shape.code,
});
export type ChatSignInCode = z.infer<typeof ChatSignInCodeSchema>;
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
      hosts: z
        .array(
          z.object({
            host: z.string(),
            standing: z.enum(['missing', 'held', 'refused', 'own', 'ended']),
            mark: z.string().nullable(),
            answers: z
              .boolean()
              .describe('False while the host gives this machine no answer'),
          }),
        )
        .nullish()
        .describe(
          'For a sign-in that stands for several hosts; null while none of them had the time to answer',
        ),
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
