import { z } from 'zod';

import {
  CustomInstructionsSchema,
  type PermissionOver,
  RunAwaitingSchema,
  RunWireSchema,
  SETTINGS_NOTICE_KINDS,
  StartRunsAsSchema,
  USER_ITEM_ACTIONS,
  UserItemPrUrlSchema,
  UserItemTextSchema,
} from '../agents/chat.types';
import { TaskStatusSchema } from '../tasks/tasks.types';
import { chatChipsSchema } from '../teams/teams.types';

const HOUR_MS = 60 * 60_000;

/** How far back a card's newest contact with the manager is looked for. */
export const CONTACT_LOOKBACK_MS = 24 * HOUR_MS;

/** How long a reply credit lasts after the manager's message. */
export const REPLY_CREDIT_MS = 2 * HOUR_MS;

/** How long an item the user ticked off stays off: the manager may not add its words again. */
export const USER_DONE_HOLDS_MS = 24 * HOUR_MS;

/** The status table's caps: the lines a manager turn reads, and their width. */
export const STATUS_SUFFIX_MAX_LINES = 40;
export const STATUS_SUFFIX_LINE_MAX = 160;

/** The board's computed columns; never dragged. */
export const CommandCenterColumnSchema = z
  .enum(['working', 'waiting', 'idle', 'in_review', 'done'])
  .meta({ id: 'CommandCenterColumn' });
export type CommandCenterColumn = z.infer<typeof CommandCenterColumnSchema>;

export const CommandCenterTaskRefSchema = z
  .object({
    id: z.string(),
    identifier: z
      .string()
      .nullable()
      .describe("The card's identifier (GEN-12), or null when none is known"),
    title: z.string(),
    status: TaskStatusSchema,
  })
  .meta({ id: 'CommandCenterTaskRef' });
export type CommandCenterTaskRef = z.infer<typeof CommandCenterTaskRefSchema>;

export const CommandCenterCardSchema = z
  .object({
    run: RunWireSchema,
    task: CommandCenterTaskRefSchema.nullable().describe(
      'The board card this thread works, or null',
    ),
    handle: z
      .string()
      .nullable()
      .describe("The thread's roster handle (t3) on the manager, or null"),
    note: z.string().nullable().describe("The manager's own note on it"),
    column: CommandCenterColumnSchema,
    activity: z
      .string()
      .nullable()
      .describe(
        "The thread's newest words, or a finished one's report, cut short; markdown and line breaks as written, which the card draws as plain text",
      ),
    report: z
      .string()
      .nullable()
      .describe(
        'What a finished thread reported, whole: the message its agent marked as the answer, else its recorded outcome, else the newest message of its agent that carries news; null while it is not finished',
      ),
    answered: z
      .boolean()
      .describe('report is the message its agent marked as the answer'),
    agentReport: z
      .string()
      .nullable()
      .describe(
        "The agent's own message behind a recorded outcome that stands in report; null when report is that message, or it said nothing else",
      ),
    later: z
      .string()
      .nullable()
      .describe(
        'News its agent wrote after the answer it marked and did not mark; null when there is none',
      ),
    said: z
      .string()
      .nullable()
      .describe(
        "The newest words of the agent of a thread the manager started, never the user's; null for any other thread, or while it said nothing",
      ),
    failure: z
      .string()
      .nullable()
      .describe(
        "Why a failed thread stopped: its newest error's message; null while it has not failed or no error says why",
      ),
    retryRefused: z
      .boolean()
      .optional()
      .describe(
        "True for a failed chat an agent leads whose failed turn holds no message of the user's to send again, so Retry is refused",
      ),
    contact: z.object({
      lastAt: z
        .string()
        .nullable()
        .describe('The newest message between it and the manager'),
      awaitingReply: z
        .boolean()
        .describe('The manager waits on its reply to a message'),
    }),
    reply: z
      .object({
        at: z.string().describe('When the user sent it'),
        text: z
          .string()
          .describe('What the user wrote, capped; empty for a picture alone'),
      })
      .nullable()
      .describe(
        "The user's newest message to the thread when it came after its outcome, so the outcome's needsYou is answered and its summary may be out of date; null otherwise",
      ),
    outcomeOutdated: z
      .boolean()
      .describe(
        "Whether the outcome's needsYou is no longer open: something came after the thread's recorded outcome — the user's message (reply), or a later turn of its own that ended with no outcome recorded since, so its summary may be out of date — or it asked to merge and every pull request of the thread is merged",
      ),
    finishKey: z
      .string()
      .nullable()
      .describe(
        'A short hash naming this finish of a done thread, or this failure of a failed one, which a dismissal of it records; null for any other thread',
      ),
  })
  .meta({ id: 'CommandCenterCard' });
export type CommandCenterCard = z.infer<typeof CommandCenterCardSchema>;

// No `.meta({ id })` — a RESPONSE DTO ROOT.
export const CommandCenterBoardSchema = z.object({
  generatedAt: z.string(),
  manager: RunWireSchema.nullable().describe(
    "The manager's own chat, or null while there is none",
  ),
  managerAwaiting: RunAwaitingSchema.nullable().describe(
    'What the manager itself waits on the user for, leaving out the questions of threads it relays; null while it asks nothing of its own',
  ),
  managerAddressed: z
    .boolean()
    .describe(
      'Whether the user has ever written to the manager; false while there is none',
    ),
  managerFailed: CommandCenterCardSchema.nullable().describe(
    "The manager's own chat as a card while its last turn failed, since it is never one of cards; null otherwise",
  ),
  pendingStarts: z
    .number()
    .int()
    .describe(
      "Threads the manager asked to start that wait on the user's Start",
    ),
  cards: z.array(CommandCenterCardSchema),
});
export type CommandCenterBoard = z.infer<typeof CommandCenterBoardSchema>;

/** The composer settings the manager's chat opens with. */
export const StartCommandCenterChatSchema = chatChipsSchema
  .extend({
    agentId: z
      .string()
      .min(1)
      .optional()
      .describe(
        'The saved agent the manager works as: its CLI, model, account and compaction are used instead of the ones sent here, and its approvals wherever they are stricter. One that lives in a single project is refused, since the manager works for all of them',
      ),
  })
  .meta({ id: 'StartCommandCenterChat' });
export type StartCommandCenterChatInput = z.infer<
  typeof StartCommandCenterChatSchema
>;

/**
 * TWIN PARSER: the body `apps/ui/src/main/command-center-instructions-push.ts`
 * sends, built from `Settings.commandCenterInstructions`.
 */
export const CommandCenterInstructionsConfigSchema = z
  .object({
    instructions: CustomInstructionsSchema.describe(
      "The user's standing instructions for the command center manager; empty for none",
    ),
  })
  .meta({ id: 'CommandCenterInstructionsConfig' });
export type CommandCenterInstructionsConfig = z.infer<
  typeof CommandCenterInstructionsConfigSchema
>;

export const CommandCenterChatsDiscardedSchema = z.object({
  deleted: z.number().int(),
});

/** One approved start Electron main's drain starts. */
const StartedBySchema = z
  .enum(['manager', 'user'])
  .describe(
    "Who the run is started for: the command center's manager, or the user's own press of a system analysis's Implement right away",
  );

export const CommandCenterStartSchema = z
  .discriminatedUnion('kind', [
    z.object({
      kind: z.literal('card'),
      taskId: z.string(),
      projectId: z.string(),
      title: z.string(),
      status: TaskStatusSchema,
      folder: z
        .string()
        .describe(
          "The card's folder, else its project's — where the worktree is cut",
        ),
      checkout: z
        .boolean()
        .describe(
          "Whether the run works in that folder's current checkout, with no worktree cut for it",
        ),
      elsewhere: z
        .boolean()
        .describe(
          'Whether its agent works on another machine, so no worktree is cut here',
        ),
      startedBy: StartedBySchema,
    }),
    z.object({
      kind: z
        .literal('thread')
        .describe(
          "A thread with no board card, started in its project's folder",
        ),
      startId: z.string(),
      projectId: z.string(),
      title: z.string(),
      folder: z
        .string()
        .describe("The project's folder, where the thread runs"),
      startedBy: StartedBySchema,
    }),
  ])
  .meta({ id: 'CommandCenterStart' });
export type CommandCenterStart = z.infer<typeof CommandCenterStartSchema>;

// No `.meta({ id })` — a RESPONSE DTO ROOT.
export const CommandCenterStartsSchema = z.object({
  starts: z.array(CommandCenterStartSchema),
});

/** The longest failure reason a start drain reports. */
export const START_FAILURE_MAX_CHARS = 1000;

/** Where a cardless start stands, for its Start card. */
export const CommandCenterThreadStartStateSchema = z
  .object({
    startId: z.string(),
    state: z.enum(['waiting', 'approved', 'started', 'declined', 'failed']),
    runId: z.string().nullable(),
    failure: z.string().nullable(),
  })
  .meta({ id: 'CommandCenterThreadStartState' });
export type CommandCenterThreadStartState = z.infer<
  typeof CommandCenterThreadStartStateSchema
>;

/** One thread of a group, as `command_center_start_groups.works` keeps it. */
export const StartGroupWorkSchema = z.object({
  /** `thread`: a `command_center_thread_starts` row; `card`: a board card. */
  kind: z.enum(['thread', 'card']),
  id: z.string(),
  title: z.string(),
  projectId: z.string(),
  runsAs: StartRunsAsSchema,
  /** The machine it starts on, as the user was asked; null is this Mac. */
  location: z.string().nullable().default(null),
  /** When it was asked for: what tells a card's request from a later one. */
  requestedAt: z.string(),
  runId: z.string().nullable(),
  ended: z.enum(['declined', 'failed']).nullable(),
  reason: z.string().nullable(),
  /** Its start was cut off by Geniro stopping. */
  interrupted: z.boolean().optional(),
});
export type StartGroupWork = z.infer<typeof StartGroupWorkSchema>;

export const StartGroupWorkStateSchema = z
  .enum(['waiting', 'starting', 'started', 'declined', 'failed'])
  .meta({ id: 'StartGroupWorkState' });
export type StartGroupWorkState = z.infer<typeof StartGroupWorkStateSchema>;

export const StartGroupWorkWireSchema = z
  .object({
    id: z.string(),
    kind: z.enum(['thread', 'card']),
    identifier: z
      .string()
      .nullable()
      .describe('The number of its board card, or null for one with no card'),
    title: z.string(),
    projectId: z.string(),
    project: z.string(),
    brief: z.string(),
    runsAs: StartRunsAsSchema,
    location: z
      .string()
      .nullable()
      .describe(
        'Where it works, or is to work once it starts: `machine:<id>`; null is this Mac',
      ),
    state: StartGroupWorkStateSchema,
    reason: z
      .string()
      .nullable()
      .describe('Why it could not start; null otherwise'),
    runId: z.string().nullable(),
    startedAt: z.string().nullable(),
    place: z
      .enum(['open', 'archived', 'deleted'])
      .nullable()
      .describe('Where its thread is now; null before it has one'),
    returnedAt: z
      .string()
      .nullable()
      .describe(
        'When its thread last did anything, once nothing more is coming from it; null while it works, waits or has no thread',
      ),
    report: z
      .string()
      .nullable()
      .describe(
        'What an archived thread reported last; null for any other, whose board card says it',
      ),
  })
  .meta({ id: 'StartGroupWork' });

// No `.meta({ id })` — a RESPONSE DTO ROOT.
export const StartGroupSchema = z.object({
  id: z.string(),
  chatRunId: z.string().describe('The chat that asked for these threads'),
  works: z.array(StartGroupWorkWireSchema).describe('In the order asked for'),
});
export type StartGroupWire = z.infer<typeof StartGroupSchema>;

export const SettingsNoticeKindSchema = z
  .enum(SETTINGS_NOTICE_KINDS)
  .meta({ id: 'SettingsNoticeKind' });

/** The kinds whose readings live in Electron main, reported by the desktop window. */
export const REPORTED_NOTICE_KINDS = [
  'agent-updates',
  'agent-sign-in',
] as const satisfies readonly (typeof SETTINGS_NOTICE_KINDS)[number][];

export const NOTICE_ITEMS_MAX = 200;
export const NOTICE_ITEM_MAX_CHARS = 500;

export const SettingsNoticeSchema = z
  .object({
    id: z.string(),
    kind: SettingsNoticeKindSchema,
    key: z
      .string()
      .describe(
        'What the notice is about: its kind, or `share-sign-in:<destination id>`',
      ),
    items: z
      .array(z.string())
      .describe(
        'What waits now, as last read — a version, `<cli>@<version>`, `<cli>:<config dir>`, a share id or a memory finding id; a dismissed notice keeps what it showed',
      ),
    label: z
      .string()
      .nullable()
      .describe(
        "What a `share-sign-in` notice's storage is called, as its Sign in button names it; null for every other kind",
      ),
    openedAt: z.string().describe('When it was first read, ISO 8601'),
    resolvedAt: z
      .string()
      .nullable()
      .describe('When its reason went, ISO 8601; null while it stands'),
    dismissedAt: z
      .string()
      .nullable()
      .describe('When the user dismissed it, ISO 8601; null when not'),
  })
  .meta({ id: 'SettingsNotice' });
export type SettingsNotice = z.infer<typeof SettingsNoticeSchema>;

export const ThreadDoneDismissalSchema = z
  .object({
    runId: z.string().describe('The thread whose Done cards were dismissed'),
    throughSeq: z
      .number()
      .int()
      .describe(
        'The manager chat seq of the newest Done row dismissed; every Done row of the thread at or below it draws nothing',
      ),
    finishKey: z
      .string()
      .nullable()
      .describe(
        "The board card's finishKey when the thread's finish was dismissed: while the card names the same one it stays dismissed; null when the thread was not on the board",
      ),
    dismissedAt: z
      .string()
      .describe(
        'When the user last dismissed it, ISO 8601: a finish that came before it stays dismissed when the key it was dismissed under no longer reads the same',
      ),
  })
  .meta({ id: 'ThreadDoneDismissal' });

// No `.meta({ id })` — a RESPONSE DTO ROOT.
export const SettingsNoticesSchema = z.object({
  notices: z.array(SettingsNoticeSchema),
  doneDismissals: z
    .array(ThreadDoneDismissalSchema)
    .describe("How far each thread's Done cards were dismissed"),
});
export type SettingsNotices = z.infer<typeof SettingsNoticesSchema>;

export const DismissThreadDoneSchema = z
  .object({
    seq: z
      .number()
      .int()
      .min(1)
      .optional()
      .describe(
        'The manager chat seq of the Done row whose card is dismissed; left out, every Done row of the thread written so far is',
      ),
    finishKey: z
      .string()
      .min(1)
      .optional()
      .describe(
        "The board card's finishKey the user saw, read only with no seq: a thread whose finish is another by now is left as it is",
      ),
  })
  .meta({ id: 'DismissThreadDone' });

/**
 * What the desktop window reads now for the kinds Electron main holds: a kind
 * listed with no items has nothing waiting, a kind left out was not read, and
 * an unsettled item is one whose answer is not known right now.
 */
export const SettingsNoticeReadingsSchema = z
  .object({
    readings: z
      .array(
        z.object({
          kind: z.enum(REPORTED_NOTICE_KINDS),
          items: z
            .array(z.string().min(1).max(NOTICE_ITEM_MAX_CHARS))
            .max(NOTICE_ITEMS_MAX),
          unsettled: z
            .array(z.string().min(1).max(NOTICE_ITEM_MAX_CHARS))
            .max(NOTICE_ITEMS_MAX)
            .describe(
              'Items not known right now (a check under way or failed, an account not asked yet): their notices stay as they are',
            ),
        }),
      )
      .max(REPORTED_NOTICE_KINDS.length),
  })
  .meta({ id: 'SettingsNoticeReadings' });
export type SettingsNoticeReadings = z.infer<
  typeof SettingsNoticeReadingsSchema
>;

/** Why the roster holds a thread. */
export const RosterReasonSchema = z.enum(['auto', 'manager', 'user']);
export type RosterReason = z.infer<typeof RosterReasonSchema>;

export const UserItemActionSchema = z
  .enum(USER_ITEM_ACTIONS)
  .meta({ id: 'UserItemAction' });

export const UserItemAuthorSchema = z
  .enum(['user', 'manager'])
  .meta({ id: 'UserItemAuthor' });
export type UserItemAuthor = z.infer<typeof UserItemAuthorSchema>;

export const UserItemSchema = z
  .object({
    id: z.string(),
    text: z.string(),
    action: UserItemActionSchema.nullable(),
    runId: z
      .string()
      .nullable()
      .describe('The thread it is about, which may be deleted since, or null'),
    projectId: z.string().nullable(),
    prUrl: z.string().nullable(),
    createdBy: UserItemAuthorSchema,
    createdAt: z.string(),
    doneAt: z
      .string()
      .nullable()
      .describe('When it was ticked off; null while it is open'),
  })
  .meta({ id: 'UserItem' });
export type UserItemWire = z.infer<typeof UserItemSchema>;

// No `.meta({ id })` — a RESPONSE DTO ROOT.
export const UserItemsSchema = z.object({
  items: z.array(UserItemSchema).describe('The open items, oldest first'),
});
export type UserItems = z.infer<typeof UserItemsSchema>;

export const CreateUserItemSchema = z
  .object({
    text: UserItemTextSchema,
    action: UserItemActionSchema.nullish(),
    runId: z.string().min(1).nullish(),
    projectId: z.string().min(1).nullish(),
    prUrl: UserItemPrUrlSchema.nullish(),
  })
  .meta({ id: 'CreateUserItem' });
export type CreateUserItem = z.infer<typeof CreateUserItemSchema>;

export const UpdateUserItemSchema = z
  .object({
    text: UserItemTextSchema.optional(),
    done: z
      .boolean()
      .optional()
      .describe('True ticks it off; false opens it again'),
  })
  .meta({ id: 'UpdateUserItem' });
export type UpdateUserItem = z.infer<typeof UpdateUserItemSchema>;

/**
 * TWIN PARSER: `parseCommandCenterChanged` in
 * `apps/ui/src/renderer/daemon-client.ts`.
 */
export interface CommandCenterChangedEvent {
  runIds: string[];
  reason:
    | 'status'
    | 'items'
    | 'roster'
    | 'task'
    | 'refiled'
    | 'start'
    | 'notices'
    | 'permission'
    | 'deleted';
}

/** How long a standing permission lasts when the user named no time. */
export const PERMISSION_DEFAULT_MS = 12 * HOUR_MS;
export const PERMISSION_MAX_MS = 7 * 24 * HOUR_MS;
/** How long the manager is told of each turn that a thread's permission ended. */
export const PERMISSION_END_TOLD_MS = 24 * HOUR_MS;

export type PermissionEnd =
  | PermissionOver
  | 'replaced'
  | 'withdrawn'
  | 'archived'
  | 'deleted'
  | 'removed';

export const StandingPermissionSchema = z
  .object({
    id: z.string(),
    words: z.string().describe('The whole message of the user that gave it'),
    givenAt: z.string(),
    until: z.string(),
    threads: z.array(
      z.object({
        runId: z.string(),
        title: z.string(),
        state: z
          .enum(['stands', 'unconfirmed', 'ending', 'out-of-reach'])
          .describe(
            '`unconfirmed`: nobody knows yet whether the thread got it. `ending`: it was ended, and the machine has not taken the word, so the thread may still go by it. `out-of-reach`: the machine was taken out of Geniro first, and only its time ends it there',
          ),
        machine: z
          .string()
          .nullable()
          .describe('The machine the thread runs on; null for this one'),
      }),
    ),
  })
  .meta({ id: 'StandingPermission' });
export type StandingPermissionWire = z.infer<typeof StandingPermissionSchema>;

// No `.meta({ id })` — a RESPONSE DTO ROOT.
export const StandingPermissionsSchema = z.object({
  permissions: z
    .array(StandingPermissionSchema)
    .describe('What the user allowed threads ahead of time and stands now'),
});
export type StandingPermissions = z.infer<typeof StandingPermissionsSchema>;

export const EndPermissionSchema = z
  .object({
    runId: z
      .string()
      .min(1)
      .optional()
      .describe('End it for this thread alone; every thread of it otherwise'),
  })
  .meta({ id: 'EndPermission' });
