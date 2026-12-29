import { z } from 'zod';

import {
  AgentOptionsSchema,
  CloudSourceSchema,
  commitShaSchema,
} from '../agents/chat.types';
import {
  CustomInstructionsSchema,
  ReplyLanguageSchema,
} from '../agents/chat.types';

/** What a program with an access key may do: read every chat of this Geniro, or run chats as well. */
export const ACCESS_RIGHTS = ['read', 'run'] as const;
export type AccessRight = (typeof ACCESS_RIGHTS)[number];

/** The access key a request came with, as Electron main or the server recognised it. */
export interface AccessKey {
  id: string;
  name: string;
  right: AccessRight;
}

/** The longest message, answer or first message a program may send. */
export const EXTERNAL_TEXT_MAX_CHARS = 100_000;
export const EXTERNAL_PAGE_DEFAULT = 50;
export const EXTERNAL_PAGE_MAX = 200;
export const IDEMPOTENCY_KEY_MAX_CHARS = 200;

const TextSchema = z
  .string()
  .max(EXTERNAL_TEXT_MAX_CHARS)
  .refine((text) => text.trim().length > 0, 'must not be empty');
const NameSchema = z.string().trim().min(1).max(200);

export const ExternalStatusSchema = z
  .enum(['running', 'waiting', 'completed', 'failed', 'stopped'])
  .describe(
    'running: the agent works; waiting: it asked something and waits; completed, failed, stopped: how the newest turn ended',
  )
  .meta({ id: 'ChatStatus' });
export type ExternalStatus = z.infer<typeof ExternalStatusSchema>;

const NamedSchema = z.object({ id: z.string(), name: z.string() });

export const ExternalChatSchema = z
  .object({
    id: z.uuid(),
    status: ExternalStatusSchema,
    title: z.string().nullable(),
    agent: NamedSchema.describe('A saved agent, or an agent CLI by its name'),
    project: NamedSchema.nullable(),
    createdAt: z.iso.datetime(),
  })
  .meta({ id: 'Chat' });
export type ExternalChat = z.infer<typeof ExternalChatSchema>;

export const ExternalQuestionSchema = z
  .object({
    id: z.string().describe('What an answer names in `question`'),
    text: z.string(),
    options: z
      .array(z.string())
      .optional()
      .describe('The offered answers; any other text is an answer too'),
  })
  .meta({ id: 'Question' });

export const ExternalApprovalSchema = z
  .object({
    id: z.string().describe('What an answer names in `question`'),
    tool: z.string(),
    text: z.string().describe('The command it asks to run'),
  })
  .meta({ id: 'Approval' });

export const WaitingInGeniroSchema = z
  .object({ title: z.string() })
  .meta({ id: 'WaitingInGeniro' });

/** What an agent waits for, the open cards of a chat, one shape per event name. */
export const ExternalWaitingSchema = z
  .discriminatedUnion('event', [
    z.object({ event: z.literal('question'), data: ExternalQuestionSchema }),
    z.object({ event: z.literal('approval'), data: ExternalApprovalSchema }),
    z.object({
      event: z.literal('waiting_in_geniro'),
      data: WaitingInGeniroSchema,
    }),
  ])
  .meta({ id: 'Waiting' });
export type ExternalWaiting = z.infer<typeof ExternalWaitingSchema>;

const NothingSchema = z.object({});

export const ExternalEventSchema = z
  .discriminatedUnion('event', [
    z.object({
      event: z.literal('message'),
      data: z.object({ role: z.enum(['user', 'assistant']), text: z.string() }),
    }),
    z.object({
      event: z.literal('tool'),
      data: z.object({ name: z.string() }),
    }),
    ...ExternalWaitingSchema.options,
    z.object({
      event: z.literal('answered'),
      data: z.object({ id: z.string() }),
    }),
    z.object({ event: z.literal('done'), data: NothingSchema }),
    z.object({ event: z.literal('stopped'), data: NothingSchema }),
    z.object({
      event: z.literal('error'),
      data: z.object({ message: z.string() }),
    }),
  ])
  .meta({ id: 'ChatEventBody' });
export type ExternalEventBody = z.infer<typeof ExternalEventSchema>;

export const NumberedEventSchema = z
  .intersection(
    z.object({
      seq: z
        .number()
        .int()
        .describe('Its number in the chat; `after` continues past it'),
      at: z.iso.datetime(),
    }),
    ExternalEventSchema,
  )
  .meta({ id: 'ChatEvent' });
export type NumberedEvent = z.infer<typeof NumberedEventSchema>;

export const ExternalStateSchema = z
  .object({
    status: ExternalStatusSchema,
    waiting: z.array(ExternalWaitingSchema),
  })
  .meta({ id: 'ChatState' });
export type ExternalState = z.infer<typeof ExternalStateSchema>;

export const ExternalChatPageSchema = z.object({
  chats: z.array(ExternalChatSchema),
  next: z
    .string()
    .nullable()
    .describe('What `before` takes for the next page; null on the last one'),
});
export type ExternalChatPage = z.infer<typeof ExternalChatPageSchema>;

export const ExternalChatReadingSchema = z.object({
  chat: ExternalChatSchema,
  waiting: z.array(ExternalWaitingSchema),
  events: z.array(NumberedEventSchema),
  next: z
    .number()
    .int()
    .nullable()
    .describe('What `after` takes for the next page; null on the last one'),
});
export type ExternalChatReading = z.infer<typeof ExternalChatReadingSchema>;

export const ExternalSentSchema = z.object({
  id: z.uuid(),
  status: ExternalStatusSchema,
  seq: z
    .number()
    .int()
    .describe('The number of the message: what comes of it is after'),
});
export type ExternalSent = z.infer<typeof ExternalSentSchema>;

export const ExternalAnsweredSchema = z.object({
  status: ExternalStatusSchema,
});
export type ExternalAnswered = z.infer<typeof ExternalAnsweredSchema>;

export const ExternalStoppedSchema = z.object({
  stopped: z.boolean().describe('false when nothing was running'),
});
export type ExternalStopped = z.infer<typeof ExternalStoppedSchema>;

/** What only this machine's own process knows of a new chat; the gate adds it and refuses it from a client. */
export const StartContextSchema = z.strictObject({
  customInstructions: CustomInstructionsSchema.optional(),
  replyLanguage: ReplyLanguageSchema.optional(),
  agentOptions: AgentOptionsSchema.optional(),
  startSha: commitShaSchema.optional(),
  startDirty: z.boolean().optional(),
  cloudSource: CloudSourceSchema.nullable().optional(),
});
export type StartContext = z.infer<typeof StartContextSchema>;

export const StartChatSchema = z.strictObject({
  agent: NameSchema.describe(
    'The id or name of a saved agent, or the name of an agent CLI',
  ),
  project: NameSchema.optional().describe(
    'The id, card prefix or name of a project; may be left out when the agent lives in one, or there is only one',
  ),
  message: TextSchema,
});
export type StartChat = z.infer<typeof StartChatSchema>;

export const StartChatHereSchema = StartChatSchema.extend({
  context: StartContextSchema.optional(),
});
export type StartChatHere = z.infer<typeof StartChatHereSchema>;

export const StartFolderSchema = z.object({
  folder: z
    .string()
    .nullable()
    .describe('Where the chat will work; null for a chat already started'),
});
export type StartFolder = z.infer<typeof StartFolderSchema>;

export const SendExternalMessageSchema = z.strictObject({
  message: TextSchema,
});

export const AnswerExternalSchema = z
  .strictObject({
    question: z.string().min(1).max(500).describe('The id of the question'),
    answer: TextSchema.optional().describe('For a question: the answer'),
    allow: z
      .boolean()
      .optional()
      .describe('For an approval: allow it once, or refuse it'),
  })
  .refine(
    ({ answer, allow }) => (answer === undefined) !== (allow === undefined),
    'send exactly one of answer and allow',
  );
export type AnswerExternal = z.infer<typeof AnswerExternalSchema>;

/** A stop asks for nothing; an empty body and none are the same. */
export const StopExternalChatSchema = z.preprocess(
  (body) => body ?? {},
  z.strictObject({}),
);

const PageSizeSchema = z.coerce
  .number()
  .int()
  .min(1)
  .max(EXTERNAL_PAGE_MAX)
  .default(EXTERNAL_PAGE_DEFAULT);
const AfterSchema = z.coerce.number().int().min(-1).default(-1);

export const ListExternalChatsQuerySchema = z.strictObject({
  project: NameSchema.optional(),
  limit: PageSizeSchema,
  before: z.string().max(200).optional(),
});
export type ListExternalChatsQuery = z.infer<
  typeof ListExternalChatsQuerySchema
>;

export const ReadExternalChatQuerySchema = z.strictObject({
  after: AfterSchema,
  limit: PageSizeSchema,
});
export type ReadExternalChatQuery = z.infer<typeof ReadExternalChatQuerySchema>;

export const FollowExternalChatQuerySchema = z.strictObject({
  after: AfterSchema.optional(),
});

export const ExternalErrorSchema = z.object({
  error: z.object({ code: z.string(), message: z.string() }),
});
