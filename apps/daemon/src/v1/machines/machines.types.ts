import { z } from 'zod';

import { AgentKindSchema } from '../runs/runs.types';

/**
 * The language two Geniros speak about a chat one of them keeps a copy of.
 * Raised when an older side could not read a newer one's answer.
 */
export const MACHINE_EXCHANGE_FORMAT = 1;

/** What a program or a thread may say at once, and room for the card a person's text rides in. */
const askedText = z.string().min(1).max(200_000);
const messageId = z.uuid();
/** A `ThreadPermission`. */
const permissionSchema = z.object({
  from: z.string().min(1).max(200).optional(),
  words: askedText,
  handle: z.string().max(100),
  givenAt: z.iso.datetime(),
  until: z.iso.datetime(),
});

/**
 * What a Geniro does with a chat by itself, with no request of a window to
 * pass on. It is done by the Geniro the chat runs on, under the limits of
 * whoever asked: a program's key, an autopilot nobody watches, another thread.
 */
export const ChatAskSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('message'),
    text: askedText,
    messageId,
    byPerson: z.boolean(),
  }),
  z.object({ kind: z.literal('programSend'), text: askedText, messageId }),
  z.object({
    kind: z.literal('programAnswer'),
    question: z.string().min(1).max(500),
    answer: askedText.optional(),
    allow: z.boolean().optional(),
  }),
  z.object({ kind: z.literal('programStop') }),
  z.object({
    kind: z.literal('threadMessage'),
    text: askedText,
    sender: z.object({
      target: z.enum(['chat', 'team']),
      runId: z.string().min(1).max(200),
      memberId: z.string().min(1).max(200),
      conversationId: z.string().max(200).nullable(),
      caller: z.string().min(1).max(500),
      member: z.string().max(500).nullable(),
      title: z.string().max(1_000),
      forUser: z.boolean(),
    }),
    replyCreditUntil: z.iso.datetime().nullable(),
    permission: permissionSchema
      .optional()
      .describe('What the user let the thread do without them'),
  }),
  z.object({
    kind: z.literal('permissionEnded'),
    managerRunId: z.string().min(1).max(200),
    permission: permissionSchema.describe(
      'It and what its giver allowed the thread before it are over',
    ),
  }),
  /** Whether a permission whose message got no answer came. If not, it is not taken later either. */
  z.object({
    kind: z.literal('permissionHeld'),
    managerRunId: z.string().min(1).max(200),
    permission: permissionSchema,
  }),
  /** A question goes back to its agent next, which reads in it what the user allowed. */
  z.object({ kind: z.literal('questionReturns') }),
  z.object({
    kind: z.literal('addAgent'),
    agent: z
      .record(z.string(), z.unknown())
      .describe('A `SavedAgentWire`, as it stands where the user picked it'),
  }),
  z.object({ kind: z.literal('archiveIdle') }),
  /** The user put its flag away where the chat was started. */
  z.object({ kind: z.literal('lowerFlag'), seq: z.number().int().min(0) }),
  z.object({
    kind: z.literal('raiseFlag'),
    message: z.string().min(1).max(10_000),
    action: z.enum(['approve', 'check']),
    replaces: z
      .boolean()
      .describe('Whether it takes the place of a flag that stands already'),
  }),
  z.object({
    kind: z.literal('wake'),
    wake: z
      .object({
        key: z.string().min(1).max(500),
        owner: z.record(z.string(), z.unknown()),
        prompt: z.string(),
        note: z.string().nullable(),
        row: z.record(z.string(), z.unknown()),
      })
      .describe('A `HostWake`: what Geniro did for its agent there'),
  }),
  z.object({
    kind: z.literal('lessonRow'),
    row: z
      .object({
        kind: z.enum(['lessons', 'lesson_outcome']),
        payload: z.record(z.string(), z.unknown()),
      })
      .describe('What reflecting on the chat came to, as its row holds it'),
  }),
  z.object({ kind: z.literal('held'), proceed: z.boolean() }),
  /** Its card is finished: what it left running ends, and its folder may go. */
  z.object({ kind: z.literal('finishWork') }),
  z.object({
    kind: z.literal('answerCard'),
    request: z.string().min(1).max(500),
    allow: z.boolean(),
    answer: askedText.optional(),
    optionId: z.string().max(500).optional(),
    images: z
      .array(z.object({ mediaType: z.string(), data: z.string() }))
      .optional(),
    unsentAnswer: askedText.optional(),
    userWords: askedText
      .optional()
      .describe('What the user said to the manager that passes this on'),
    returned: z
      .literal(true)
      .optional()
      .describe('No answer: the user let the agent go on without them'),
  }),
  z.object({
    kind: z.literal('taskInstructions'),
    text: askedText
      .nullable()
      .describe('The card block of `Run.taskInstructions`; null drops it'),
  }),
  z.object({
    kind: z.literal('cardSettings'),
    settings: z
      .object({
        approval: z.string().optional(),
        model: z.string().optional(),
        effort: z.string().optional(),
        contextWindow: z.string().optional(),
        modelParameters: z.record(z.string(), z.string()).optional(),
      })
      .describe('What the card says its bare CLI runs with'),
    membersInAuto: z
      .boolean()
      .describe('Whether every member of a team chat works without asking'),
  }),
  z.object({
    kind: z.literal('taskBrief'),
    label: z.string().max(1_000),
    text: askedText.describe(
      'The brief of the card, joined into a running turn',
    ),
  }),
]);
export type ChatAsk = z.infer<typeof ChatAskSchema>;
export type ChatAskOf<Kind extends ChatAsk['kind']> = Extract<
  ChatAsk,
  { kind: Kind }
>;

/** Who keeps what an agent's card changes: each prepares its own cards and writes them. */
export const HomeCardChannelSchema = z.enum([
  'resource',
  'schedule',
  'team',
  'instructions',
  'plugin',
]);
export type HomeCardChannel = z.infer<typeof HomeCardChannelSchema>;

/**
 * What a chat needs of the Geniro it was started from, asked by the one it
 * runs on: that Geniro's board, saved chats, other threads and browser. It says
 * who asks and what; what that one may do is judged there (`HomeDoor`).
 */
export const HomeAskSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('tool'),
    name: z.string().min(1).max(200),
    args: z.record(z.string(), z.unknown()),
    memberId: z.string().min(1).max(200),
    conversationId: z.string().max(200).nullable(),
    once: z
      .uuid()
      .optional()
      .describe('Asked again under the same one, it is not done twice'),
    late: z
      .number()
      .int()
      .min(0)
      .optional()
      .describe(
        'Said while this Mac was away, this many ms ago: what was done here since stands. An age, since the two clocks may differ',
      ),
  }),
  z.object({
    kind: z.literal('threadMessage'),
    toRunId: z.string().min(1).max(200),
    text: askedText,
    memberId: z.string().min(1).max(200),
    conversationId: z.string().max(200).nullable(),
    replyCreditUntil: z.iso.datetime().nullable(),
  }),
  z.object({
    kind: z.literal('share'),
    artifactId: z.string().min(1).max(200),
    title: z.string().max(1_000),
    asker: z.object({
      runId: z.string().min(1).max(200),
      memberId: z.string().min(1).max(200),
      conversationId: z.string().max(200).nullable(),
      caller: z.string().min(1).max(500),
      target: z.enum(['chat', 'team']),
    }),
  }),
  z.object({ kind: z.literal('agents') }),
  z.object({
    kind: z.literal('connections'),
    member: z.object({
      id: z.string().min(1).max(200),
      agent: AgentKindSchema,
    }),
  }),
  z.object({
    kind: z.literal('agent'),
    named: z.string().min(1).max(500),
  }),
  z.object({
    kind: z.literal('browser'),
    memberId: z.string().min(1).max(200),
    op: z.looseObject({ kind: z.string() }),
  }),
  z
    .object({
      kind: z.literal('cardPrepare'),
      memberId: z.string().min(1).max(200),
      channel: HomeCardChannelSchema,
      args: z.record(z.string(), z.unknown()),
    })
    .describe('A card that changes what this Geniro keeps: checked, not shown'),
  z
    .object({
      kind: z.literal('cardWrite'),
      channel: HomeCardChannelSchema,
      request: z.string().min(1).max(500),
    })
    .describe('Written only after the user’s own press on that very card'),
  // A finished page, pictures inside it: the Mac draws it and reads nothing else.
  z.object({ kind: z.literal('previewPage'), html: z.string().min(1) }),
]);
export type HomeAsk = z.infer<typeof HomeAskSchema>;
export type HomeAskOf<Kind extends HomeAsk['kind']> = Extract<
  HomeAsk,
  { kind: Kind }
>;

export const HomeReplySchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), value: z.unknown() }),
  z.object({ ok: z.literal(false), code: z.string(), message: z.string() }),
]);
export type HomeReply = z.infer<typeof HomeReplySchema>;

export const MACHINE_LOCATION_PREFIX = 'machine:';

/** What a card, a schedule or a thread says to work on this Mac over its agent's own place. */
export const THIS_MAC_PLACE = 'mac';

/** Where a card, a schedule or a project says it works. */
export const RunPlaceSchema = z
  .string()
  .max(200)
  .refine(
    (place) =>
      place === THIS_MAC_PLACE || place.startsWith(MACHINE_LOCATION_PREFIX),
    'not a place to run in',
  );

/** Whether chats can be started on a machine and followed now, as Electron main last saw it. */
export const MachineLinkStateSchema = z
  .enum(['ready', 'connecting', 'no-answer', 'needs-update'])
  .meta({ id: 'MachineLinkState' });
export type MachineLinkState = z.infer<typeof MachineLinkStateSchema>;

/**
 * One machine as Electron main holds it. The port is of this Mac's loopback,
 * and every connection to it is recognised before a byte goes on; the session
 * is the one the machine's window uses. Neither is written anywhere.
 */
export const MachineLinkSchema = z.object({
  id: z.string().min(1).max(200),
  name: z.string().min(1).max(200),
  geniroId: z.string().min(1).max(200),
  state: MachineLinkStateSchema,
  silentSince: z.iso.datetime().nullable(),
  port: z.number().int().min(1).max(65_535).nullable(),
  session: z.string().min(20).max(200).nullable(),
});
export type MachineLink = z.infer<typeof MachineLinkSchema>;

export const GitIdentitySchema = z.object({
  name: z.string().min(1).max(500),
  email: z.string().min(1).max(500),
});
export type GitIdentity = z.infer<typeof GitIdentitySchema>;

export const MachineLinksConfigSchema = z.object({
  machines: z.array(MachineLinkSchema).max(100),
  gitIdentity: GitIdentitySchema.nullable()
    .default(null)
    .describe(
      'What git signs commits with on this Mac, for a machine that has none',
    ),
  codeDoor: z
    .number()
    .int()
    .min(1)
    .max(65_535)
    .nullable()
    .default(null)
    .describe(
      'The port of this Mac where Electron main sends and fetches a chat’s code; null while it does not listen',
    ),
});
export type MachineLinksConfig = z.input<typeof MachineLinksConfigSchema>;

export const MachinePlaceSchema = z
  .object({
    location: z
      .string()
      .describe('What a start is given to run there: `machine:<id>`'),
    name: z.string(),
    state: MachineLinkStateSchema,
    silentSince: z
      .string()
      .nullable()
      .describe('Its last answer, while it does not answer'),
    agents: z
      .array(AgentKindSchema)
      .describe('CLIs installed there, as last read'),
  })
  .meta({ id: 'MachinePlace' });
export type MachinePlace = z.infer<typeof MachinePlaceSchema>;

export const MachinePlacesSchema = z.object({
  machines: z.array(MachinePlaceSchema),
});
export type MachinePlaces = z.infer<typeof MachinePlacesSchema>;

export const ChatPlaceSchema = z.object({
  machineId: z
    .string()
    .nullable()
    .describe('The machine the chat works on; null for this Mac'),
});
export type ChatPlace = z.infer<typeof ChatPlaceSchema>;

/**
 * What Bring to this Mac did last with the work of a chat on another machine.
 * TWIN: `BroughtCode` in `apps/ui/src/main/machine-code/code-bring.ts`, but for the last two.
 */
export const BroughtCodeSchema = z
  .object({
    branch: z
      .string()
      .nullable()
      .describe('The branch of this Mac it is on; null outside a repository'),
    files: z
      .number()
      .int()
      .describe('Files written, changed or removed in the folder'),
    left: z
      .array(z.string())
      .describe('Paths left as they are here or that could not come'),
    leftCount: z.number().int(),
    nothingNew: z.boolean(),
    branchOnly: z
      .boolean()
      .describe('git here is too old to put it into the folder'),
    canUndo: z.boolean(),
    originals: z
      .string()
      .nullable()
      .describe(
        'The folder with files of the user’s that could not be put back to their places',
      ),
    undone: z.boolean().describe('It was taken out of the folder again'),
    at: z.string(),
  })
  .meta({ id: 'BroughtCode' });
export type BroughtCode = z.infer<typeof BroughtCodeSchema>;

/** The machine a chat runs on, on the chat's own row: it names one that was removed since. */
export const RunMachineSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    heardAt: z
      .string()
      .describe('When the machine last said how this chat stands'),
    gone: z
      .boolean()
      .describe('The chat was deleted there; this copy can only be read'),
    folder: z
      .string()
      .nullable()
      .describe('The folder of this Mac it was started in'),
    brought: BroughtCodeSchema.nullable(),
    held: z
      .boolean()
      .optional()
      .describe('A stop there cut it off, and it waits for the user’s choice'),
  })
  .meta({ id: 'RunMachine' });
export type RunMachine = z.infer<typeof RunMachineSchema>;
