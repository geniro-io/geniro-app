import { z } from 'zod';

import { hasHiddenText } from '../agents/utils/hidden-text';
import type { PluginFiles } from './utils/plugin-folder';

export const PLUGINS_DIR_NAME = 'plugins';
/** The file every plugin folder must hold. */
export const PLUGIN_MANIFEST = 'plugin.yaml';
/** The manifest format this build reads. */
export const PLUGIN_FORMAT = 1;

export const PLUGIN_FILES_MAX = 50;
export const PLUGIN_FILE_MAX_BYTES = 2 * 1024 * 1024;
export const PLUGIN_FOLDER_MAX_BYTES = 5 * 1024 * 1024;
export const PLUGIN_SITES_MAX = 30;

export const PLUGIN_PLACES = ['strip', 'project'] as const;
export type PluginPlace = (typeof PLUGIN_PLACES)[number];

export const PLUGIN_SUMMARY_STATES = [
  'ok',
  'warning',
  'failed',
  'none',
] as const;
export const PLUGIN_SUMMARY_VALUE_MAX = 12;
export const PLUGIN_SUMMARY_LABEL_MAX = 40;
export const PLUGIN_SUMMARY_TEXT_MAX = 80;
export const PLUGIN_SUMMARY_BARS_MAX = 30;

/** Prefix of an `env` value that is a field of the page rather than a pointer. */
export const PLUGIN_INPUT_PREFIX = 'input:';
const PLUGIN_INPUT_RE = /^input:[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

/** Lowercase only: two slugs differing in case would name one file on macOS. */
export const PLUGIN_SLUG_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/;
export const PLUGIN_BUTTON_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
/** Only these names: `buildChildEnv` merges extra keys last, so PATH or DYLD_* from data would pick what runs. */
export const PLUGIN_ENV_NAME_RE = /^PLUGIN_[A-Z0-9_]{1,57}$/;

export const PLUGIN_NAME_MAX = 80;
export const PLUGIN_COMMAND_MAX = 4000;
export const PLUGIN_FOLDERS_MAX = 50;
export const PLUGIN_BUTTONS_MAX = 10;
export const PLUGIN_REFRESH_MINUTES_DEFAULT = 5;
export const PLUGIN_REFRESH_MINUTES_MAX = 1440;
export const PLUGIN_TIMEOUT_SECONDS_DEFAULT = 30;
export const PLUGIN_TIMEOUT_SECONDS_MAX = 120;
export const PLUGIN_BUTTON_TIMEOUT_MINUTES_DEFAULT = 10;
export const PLUGIN_BUTTON_TIMEOUT_MINUTES_MAX = 60;
export const PLUGIN_OUTPUT_MAX_CHARS = 1024 * 1024;
export const PLUGIN_ENV_VALUE_MAX = 1024;
export const PLUGIN_MIN_REFRESH_MS = 60_000;
/** How early a timer refresh may arrive and still run: ticks and request latency drift by milliseconds. */
export const PLUGIN_REFRESH_SLACK_MS = 5_000;
export const PLUGIN_ERROR_TEXT_MAX = 4096;
export const PLUGIN_NOT_JSON_HEAD = 2048;
export const PLUGIN_BUTTON_OUTPUT_TAIL_MAX = 4096;
/** The most a run may print for its message: stdout of the button `message.from` names, or one with agent steps. */
export const PLUGIN_RESULT_MAX_CHARS = 256 * 1024;

export const PLUGIN_STEPS_MAX = 5;
export const PLUGIN_STEP_SERVERS_MAX = 10;
export const PLUGIN_STEP_TOOLS_MAX = 60;
export const PLUGIN_STEP_TIMEOUT_MS = 10 * 60_000;
/** Model rounds of one agent step. */
export const PLUGIN_STEP_TURNS_MAX = 40;
export const PLUGIN_STEP_PROMPT_MAX = 64 * 1024;
/** Prefix of a server in a step's `tools` that is one of Geniro's own registry. */
export const PLUGIN_REGISTRY_SERVER_PREFIX = 'geniro:';

export const PLUGIN_WEEKDAYS = [
  'mon',
  'tue',
  'wed',
  'thu',
  'fri',
  'sat',
  'sun',
] as const;
export type PluginWeekday = (typeof PLUGIN_WEEKDAYS)[number];
export const PLUGIN_SCHEDULE_TIMES_MAX = 6;
export const PLUGIN_SCHEDULE_GAP_MINUTES = 60;
const PLUGIN_TIME_RE = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

export const PLUGIN_MESSAGE_BUTTONS_MAX = 3;

export const PLUGIN_RECORDS_MAX = 10_000;
export const PLUGIN_RECORDS_MAX_BYTES = 10 * 1024 * 1024;
export const PLUGIN_RECORD_KEY_MAX = 200;
export const PLUGIN_RECORD_VALUE_MAX = 64 * 1024;

export const PLUGIN_UNDRAWN_COMPONENTS: ReadonlySet<string> = new Set([
  'Image',
  'Video',
  'AudioPlayer',
]);

/** View components a plugin may not use: nothing a user types into, and no overlay. */
export const PLUGIN_REFUSED_COMPONENTS = [
  'TextField',
  'CheckBox',
  'ChoicePicker',
  'Slider',
  'DateTimeInput',
  'Modal',
] as const;

const oneLine = (max: number) =>
  z
    .string()
    .min(1)
    .max(max)
    .refine(
      (value) => !hasHiddenText(value, false),
      'must be one line, without control, invisible or bidirectional characters',
    );

/** One reading of MCP servers Geniro runs for a button, before its command. */
export const PluginStepFileSchema = z
  .object({
    id: z.string().regex(PLUGIN_BUTTON_ID_RE, 'letters, digits, - and _ only'),
    account: oneLine(200).optional(),
    project: oneLine(200).optional(),
    model: oneLine(100).optional(),
    prompt: z.string().min(1).max(500),
    result: z.string().min(1).max(500),
    records: z.array(oneLine(200)).max(20).optional(),
    tools: z
      .record(
        oneLine(200),
        z
          .array(
            z
              .string()
              .regex(/^[A-Za-z0-9_.-]{1,128}$/, 'must be the name of one tool'),
          )
          .min(1)
          .max(PLUGIN_STEP_TOOLS_MAX),
      )
      .refine(
        (tools) =>
          Object.keys(tools).length > 0 &&
          Object.keys(tools).length <= PLUGIN_STEP_SERVERS_MAX,
        `must name 1 to ${PLUGIN_STEP_SERVERS_MAX} servers`,
      ),
  })
  .strict();
export type PluginStepFile = z.infer<typeof PluginStepFileSchema>;

export const PluginButtonFileSchema = z
  .object({
    id: z.string().regex(PLUGIN_BUTTON_ID_RE, 'letters, digits, - and _ only'),
    command: oneLine(PLUGIN_COMMAND_MAX).optional(),
    agent: z
      .preprocess(
        (value) =>
          value === undefined || Array.isArray(value) ? value : [value],
        z.array(PluginStepFileSchema).min(1).max(PLUGIN_STEPS_MAX).optional(),
      )
      .optional(),
    confirm: z.boolean().default(false),
    timeout_minutes: z
      .number()
      .int()
      .min(1)
      .max(PLUGIN_BUTTON_TIMEOUT_MINUTES_MAX)
      .default(PLUGIN_BUTTON_TIMEOUT_MINUTES_DEFAULT),
    env: z
      .record(
        z.string().regex(PLUGIN_ENV_NAME_RE, 'must match PLUGIN_[A-Z0-9_]'),
        z
          .string()
          .max(500)
          .refine(
            (source) =>
              source === '' ||
              source.startsWith('/') ||
              PLUGIN_INPUT_RE.test(source),
            'must be a JSON pointer into the data, starting with "/", or input:<field id>',
          ),
      )
      .optional(),
  })
  .strict();

const pointer = z
  .string()
  .max(500)
  .refine(
    (value) => value === '' || value.startsWith('/'),
    'must be a JSON pointer into the data, starting with "/"',
  );

export const PluginSummaryFileSchema = z
  .object({
    value: pointer,
    label: oneLine(PLUGIN_SUMMARY_LABEL_MAX).optional(),
    state: pointer.optional(),
    bars: pointer.optional(),
    text: pointer.optional(),
  })
  .strict();
export type PluginSummaryFile = z.infer<typeof PluginSummaryFileSchema>;

export const PluginScheduleDaysSchema = z
  .array(z.enum(PLUGIN_WEEKDAYS))
  .min(1)
  .max(PLUGIN_WEEKDAYS.length)
  .refine((days) => new Set(days).size === days.length, 'names a day twice');

export const PluginScheduleTimesSchema = z
  .array(z.string().regex(PLUGIN_TIME_RE, 'must be HH:MM'))
  .min(1)
  .max(PLUGIN_SCHEDULE_TIMES_MAX)
  .refine((times) => {
    const minutes = times
      .map((time) => {
        const [hour = 0, minute = 0] = time.split(':').map(Number);
        return hour * 60 + minute;
      })
      .sort((a, b) => a - b);
    return minutes.every(
      (minute, index) =>
        index === 0 ||
        minute - minutes[index - 1]! >= PLUGIN_SCHEDULE_GAP_MINUTES,
    );
  }, 'times must be at least an hour apart');

/** When a plugin presses one of its own buttons by itself, in the Mac's local time. */
export const PluginScheduleFileSchema = z
  .object({
    press: z.string().regex(PLUGIN_BUTTON_ID_RE),
    on: z.boolean().default(true),
    days: PluginScheduleDaysSchema,
    times: PluginScheduleTimesSchema,
  })
  .strict();
export type PluginScheduleFile = z.infer<typeof PluginScheduleFileSchema>;

/** What a run of the button `from` writes into the manager's chat. */
export const PluginMessageFileSchema = z
  .object({
    from: z.string().regex(PLUGIN_BUTTON_ID_RE),
    title: oneLine(PLUGIN_NAME_MAX),
    intro: pointer.optional(),
    items: pointer,
    buttons: z
      .array(
        z
          .object({
            press: z.string().regex(PLUGIN_BUTTON_ID_RE),
            label: oneLine(40),
          })
          .strict(),
      )
      .max(PLUGIN_MESSAGE_BUTTONS_MAX)
      .default([]),
  })
  .strict();
export type PluginMessageFile = z.infer<typeof PluginMessageFileSchema>;

/** One plugin's manifest, `<userData>/plugins/<slug>/plugin.yaml`, with its defaults applied. */
export const PluginFileSchema = z
  .object({
    format: z.literal(PLUGIN_FORMAT).default(PLUGIN_FORMAT),
    name: oneLine(PLUGIN_NAME_MAX),
    enabled: z.boolean().default(true),
    folders: z
      .array(z.string().min(1).max(4096))
      .max(PLUGIN_FOLDERS_MAX)
      .default([]),
    refresh_minutes: z
      .number()
      .int()
      .min(1)
      .max(PLUGIN_REFRESH_MINUTES_MAX)
      .default(PLUGIN_REFRESH_MINUTES_DEFAULT),
    timeout_seconds: z
      .number()
      .int()
      .min(1)
      .max(PLUGIN_TIMEOUT_SECONDS_MAX)
      .default(PLUGIN_TIMEOUT_SECONDS_DEFAULT),
    command: oneLine(PLUGIN_COMMAND_MAX),
    page: z.string().min(1).max(500).optional(),
    sites: z.array(z.string().min(1).max(300)).max(PLUGIN_SITES_MAX).optional(),
    view: z.array(z.record(z.string(), z.unknown())).min(1).optional(),
    summary: PluginSummaryFileSchema.optional(),
    places: z.array(z.enum(PLUGIN_PLACES)).max(PLUGIN_PLACES.length).optional(),
    buttons: z
      .array(PluginButtonFileSchema)
      .max(PLUGIN_BUTTONS_MAX)
      .default([]),
    schedule: PluginScheduleFileSchema.optional(),
    message: PluginMessageFileSchema.optional(),
  })
  .strict();

export type PluginFile = z.infer<typeof PluginFileSchema>;
export type PluginButtonFile = z.infer<typeof PluginButtonFileSchema>;

/** A plugin as read: its file's fields with the folders expanded and canonicalized. */
export interface Plugin extends PluginFile {
  /** Each folder as written, `~` expanded and symlinks resolved when it exists. */
  resolvedFolders: string[];
}

export const PLUGIN_STATES = [
  'approved',
  'unapproved',
  'changed',
  'invalid',
] as const;
export type PluginState = (typeof PLUGIN_STATES)[number];

/** What the user approved of a plugin: an exact copy of its folder, and what runs. */
export interface ApprovedPlugin {
  hash: string;
  /** The version without `places` and the schedule's switch and times: while it stands, a result and a page stay good. */
  contentHash: string;
  /** The read-only copy's folder, which commands and buttons read their files from. */
  dir: string;
  files: PluginFiles;
  text: string;
  plugin: Plugin | null;
  /** Why the copy does not read, or null. */
  error: string | null;
}

/** One plugin folder as the store reads it. */
export interface StoredPlugin {
  slug: string;
  /** The text of its `plugin.yaml`, empty when it has none. */
  text: string;
  hash: string;
  files: PluginFiles;
  state: PluginState;
  plugin: Plugin | null;
  /** Its `plugin.yaml` alone, while that reads: `plugin` without the check of the other files. */
  manifest: Plugin | null;
  error: string | null;
  approved: ApprovedPlugin | null;
}

export const PluginSummaryReadingSchema = z
  .object({
    label: z.string().nullable(),
    value: z.string().nullable(),
    state: z.enum(PLUGIN_SUMMARY_STATES).nullable(),
    bars: z.array(z.object({ good: z.number(), bad: z.number() })).nullable(),
    text: z.string().nullable(),
    problem: z
      .string()
      .nullable()
      .describe('Which pointers of the summary found nothing in the data'),
  })
  .meta({ id: 'PluginSummaryReading' });
export type PluginSummaryReading = z.infer<typeof PluginSummaryReadingSchema>;

export const PluginRunResultSchema = z
  .object({
    at: z.string().describe('When the command finished (ISO 8601)'),
    data: z
      .unknown()
      .describe(
        "The command's stdout parsed as JSON; when the run failed, what the last run of this version that worked printed, or null; always null when only the summary was asked for",
      ),
    error: z.string().nullable(),
    exitCode: z.number().int().nullable(),
    stderrTail: z.string(),
    summary: PluginSummaryReadingSchema.nullable().describe(
      'The short reading of the data, or null for a plugin without a summary',
    ),
  })
  .meta({ id: 'PluginRunResult' });
export type PluginRunResult = z.infer<typeof PluginRunResultSchema>;

export const PLUGIN_RUN_STATES = [
  'running',
  'sent',
  'nothing',
  'done',
  'failed',
  'skipped',
] as const;

export const PluginLastRunSchema = z
  .object({
    startedAt: z.string().describe('ISO 8601'),
    finishedAt: z.string().nullable(),
    by: z.enum(['schedule', 'user']),
    state: z
      .enum(PLUGIN_RUN_STATES)
      .describe(
        '`sent` wrote a message, `nothing` found nothing to say, `done` has no message to write',
      ),
    reason: z.string().nullable().describe('Why it failed or was skipped'),
  })
  .meta({ id: 'PluginLastRun' });
export type PluginLastRun = z.infer<typeof PluginLastRunSchema>;

export const PluginScheduleStandingSchema = z
  .object({
    on: z.boolean(),
    days: z.array(z.enum(PLUGIN_WEEKDAYS)),
    times: z.array(z.string()).describe("HH:MM, the Mac's local time"),
    nextRunAt: z
      .string()
      .nullable()
      .describe('Null while it is off, paused, unapproved or runs nowhere'),
    paused: z
      .boolean()
      .describe('Stopped here by three failures in a row, until a run works'),
    runsHere: z
      .boolean()
      .describe('False when no project of Geniro lies in its folders here'),
  })
  .meta({ id: 'PluginScheduleStanding' });
export type PluginScheduleStanding = z.infer<
  typeof PluginScheduleStandingSchema
>;

export const PLUGIN_TOOL_MARKS = [
  'reads',
  'unmarked',
  'changes',
  'missing',
] as const;
export const PLUGIN_SERVER_STATES = [
  'connected',
  'needs_sign_in',
  'unavailable',
  'missing',
] as const;

export const PluginStepToolSchema = z
  .object({
    name: z.string(),
    mark: z
      .enum(PLUGIN_TOOL_MARKS)
      .describe('What the server itself says the tool does'),
    key: z.string().describe('What names it when the user ticks it'),
    checked: z
      .boolean()
      .describe('The user said that this unmarked tool only reads'),
  })
  .meta({ id: 'PluginStepTool' });
export type PluginStepTool = z.infer<typeof PluginStepToolSchema>;

export const PluginStepServerSchema = z
  .object({
    server: z.string().describe('As the plugin names it'),
    state: z
      .enum(PLUGIN_SERVER_STATES)
      .nullable()
      .describe('Null until its tools were looked up'),
    tools: z.array(PluginStepToolSchema),
  })
  .meta({ id: 'PluginStepServer' });
export type PluginStepServer = z.infer<typeof PluginStepServerSchema>;

export const PluginStepSchema = z
  .object({
    buttonId: z.string(),
    id: z.string(),
    account: z
      .string()
      .nullable()
      .describe('The CLI profile it runs under; null = the default one'),
    project: z.string().nullable(),
    model: z.string().nullable().describe('Null = the CLI’s light model'),
    servers: z.array(PluginStepServerSchema),
  })
  .meta({ id: 'PluginStep' });
export type PluginStep = z.infer<typeof PluginStepSchema>;

export const PluginAgentSchema = z
  .object({
    steps: z.array(PluginStepSchema),
    readAt: z
      .string()
      .nullable()
      .describe('When the tools were looked up; no step runs before that'),
    problem: z
      .string()
      .nullable()
      .describe('Why the tools could not all be looked up'),
  })
  .meta({ id: 'PluginAgent' });
export type PluginAgent = z.infer<typeof PluginAgentSchema>;

/** Whether a step names this tool by this key, as the user ticks it. */
export const pluginToolKey = (
  step: { buttonId: string; id: string },
  server: string,
  tool: string,
): string => JSON.stringify([step.buttonId, step.id, server, tool]);

export const PluginKeptDataSchema = z
  .object({
    id: z.string().describe('What names it, a removed plugin’s too'),
    slug: z.string(),
    name: z.string(),
    removed: z.boolean().describe('Its plugin is gone; only its data is left'),
    records: z.number().int(),
    bytes: z.number().int(),
  })
  .meta({ id: 'PluginKeptData' });
export type PluginKeptData = z.infer<typeof PluginKeptDataSchema>;
export const PluginKeptDataListSchema = z.object({
  plugins: z.array(PluginKeptDataSchema),
});

export const PLUGIN_MESSAGE_KINDS = ['items', 'notice'] as const;
export type PluginMessageKind = (typeof PLUGIN_MESSAGE_KINDS)[number];

export const PLUGIN_MESSAGE_ITEMS_MAX = 10;
export const PLUGIN_MESSAGES_KEPT = 30;
export const PLUGIN_MESSAGES_PER_DAY = 6;

export const PLUGIN_NOTICE_ACTIONS = ['mcp', 'accounts', 'plugin'] as const;

export const PluginNoticeSchema = z
  .object({
    text: z.string(),
    action: z
      .enum(PLUGIN_NOTICE_ACTIONS)
      .nullable()
      .describe('The screen of Geniro that puts it right'),
  })
  .meta({ id: 'PluginNotice' });
export type PluginNotice = z.infer<typeof PluginNoticeSchema>;

export const PluginMessageItemSchema = z
  .object({
    number: z.number().int().describe('Counted from 1'),
    id: z.string(),
    title: z.string(),
    note: z.string().nullable(),
    project: z
      .object({ id: z.string(), name: z.string(), folder: z.string() })
      .nullable(),
    link: z
      .object({ url: z.string(), site: z.string() })
      .nullable()
      .describe('An https address and the host it leads to'),
    at: z.string().nullable().describe('When it happened (ISO 8601)'),
    task: z
      .string()
      .nullable()
      .describe('The words a thread is started with; null = nothing to start'),
    answer: z
      .object({
        label: z.string(),
        at: z.string(),
        kind: z.enum(['button', 'start']),
        runId: z.string().nullable().describe('The thread its Start opened'),
        failure: z
          .string()
          .nullable()
          .describe('Why its thread could not be started; Start works again'),
      })
      .nullable(),
  })
  .meta({ id: 'PluginMessageItem' });
export type PluginMessageItem = z.infer<typeof PluginMessageItemSchema>;

export const PluginMessageButtonSchema = z
  .object({
    id: z.string(),
    label: z.string(),
    confirm: z.boolean(),
    command: z.string().nullable(),
  })
  .meta({ id: 'PluginMessageButton' });

export const PluginMessageViewSchema = z.object({
  id: z.string(),
  slug: z.string().nullable().describe('Null once the plugin is gone'),
  name: z.string(),
  kind: z.enum(PLUGIN_MESSAGE_KINDS),
  title: z.string(),
  intro: z.string().nullable(),
  at: z.string(),
  project: z
    .object({ id: z.string(), name: z.string(), folder: z.string() })
    .nullable()
    .describe('The project the plugin ran for'),
  items: z.array(PluginMessageItemSchema),
  notices: z.array(PluginNoticeSchema),
  buttons: z.array(PluginMessageButtonSchema),
  closed: z
    .enum(['replaced', 'plugin'])
    .nullable()
    .describe(
      'Why nothing can be pressed: a newer message took its place, or the plugin is gone, off or changed',
    ),
});
export type PluginMessageView = z.infer<typeof PluginMessageViewSchema>;

export const PluginItemPressSchema = z.object({
  button: z.string().regex(PLUGIN_BUTTON_ID_RE),
});
export const PluginItemStartSchema = z.object({
  projectId: z.string().min(1).describe('The project the user chose'),
});

export const PluginButtonWireSchema = z
  .object({
    id: z.string(),
    command: z
      .string()
      .nullable()
      .describe('Null for a button that only runs an agent step'),
    confirm: z.boolean(),
    env: z
      .record(z.string(), z.string())
      .describe(
        'Each variable the command reads, and where its value comes from: a JSON pointer into the data, where * is the row pressed, or input:<id>, a field of the page',
      ),
  })
  .meta({ id: 'PluginButton' });
export type PluginButtonWire = z.infer<typeof PluginButtonWireSchema>;

export const PluginPressSchema = z
  .object({
    buttonId: z.string(),
    item: z
      .number()
      .int()
      .nullable()
      .describe('The row it was pressed on, counted from 0, or null'),
    onMessage: z
      .boolean()
      .describe(
        'Pressed on an item of a message, which shows how it went itself',
      ),
    startedAt: z.string().describe('When the command started (ISO 8601)'),
    finishedAt: z
      .string()
      .nullable()
      .describe('When it ended (ISO 8601), or null while it still runs'),
    exitCode: z.number().int().nullable(),
    outputTail: z.string(),
    error: z
      .string()
      .nullable()
      .describe('Why it failed, or null when it succeeded or still runs'),
  })
  .meta({ id: 'PluginPress' });
export type PluginPress = z.infer<typeof PluginPressSchema>;

export const PluginScheduleFileWireSchema = z
  .object({
    on: z.boolean(),
    days: z.array(z.enum(PLUGIN_WEEKDAYS)),
    times: z.array(z.string()),
  })
  .meta({ id: 'PluginScheduleTimes' });

export const PluginSummarySchema = z
  .object({
    slug: z.string(),
    name: z.string().nullable().describe('Null when plugin.yaml does not read'),
    enabled: z.boolean(),
    folders: z.array(z.string()),
    refreshMinutes: z.number().int(),
    command: z.string().nullable(),
    sites: z
      .array(z.string())
      .describe('The sites its page may load data from'),
    buttons: z.array(PluginButtonWireSchema),
    hasSummary: z.boolean(),
    places: z
      .array(z.enum(PLUGIN_PLACES))
      .describe('The places it is switched on for, besides the Plugins tab'),
    hasSteps: z
      .boolean()
      .describe('Whether one of its buttons asks an agent to read MCP servers'),
    schedule: PluginScheduleFileWireSchema.nullable().describe(
      'When it runs by itself, or null for one that never does',
    ),
    records: z.number().int().describe('How many values it keeps'),
    dataId: z
      .string()
      .nullable()
      .describe('The id its kept values go by, for a delete that takes them'),
    state: z.enum(PLUGIN_STATES),
    error: z.string().nullable(),
    hash: z.string(),
    path: z.string().describe("The plugin folder's absolute path"),
    lastRunAt: z.string().nullable(),
    lastRunError: z
      .string()
      .nullable()
      .describe(
        'Why the newest run failed, or null when it succeeded or none ran',
      ),
  })
  .meta({ id: 'PluginSummary' });
export type PluginSummary = z.infer<typeof PluginSummarySchema>;

export const PluginListSchema = z.object({
  plugins: z.array(PluginSummarySchema),
});
export type PluginList = z.infer<typeof PluginListSchema>;

export const PluginPageSchema = z
  .object({
    id: z.string(),
    key: z.string(),
    open: z
      .boolean()
      .describe('Whether this page may reach the sites the plugin names'),
  })
  .meta({ id: 'PluginPage' });
export type PluginPage = z.infer<typeof PluginPageSchema>;

export const PluginBlockSchema = z
  .object({
    slug: z.string(),
    name: z.string(),
    state: z.enum(PLUGIN_STATES),
    error: z
      .string()
      .nullable()
      .describe("Why the plugin's files do not read, or null"),
    hash: z.string().describe("The folder's version: it moves with every edit"),
    contentHash: z
      .string()
      .nullable()
      .describe(
        'The approved version without its places: data and pages stay good while it stands. Null for a plugin never approved',
      ),
    folder: z.string().describe('The folder the command runs in here'),
    folderName: z
      .string()
      .describe(
        "The folder's name to show: the repository's for a worktree cut from one",
      ),
    view: z
      .array(z.record(z.string(), z.unknown()))
      .nullable()
      .describe('Null for a plugin with a page of its own'),
    page: PluginPageSchema.nullable().describe(
      'The page to frame, or null for a plugin with a view or a page that cannot be built',
    ),
    pageError: z.string().nullable(),
    refreshMinutes: z.number().int(),
    buttons: z.array(PluginButtonWireSchema),
    summary: PluginSummaryReadingSchema.nullable().describe(
      'The newest short reading, its fields null before the first run; null for a plugin without a summary',
    ),
    everyFolder: z
      .boolean()
      .describe('Set to every folder, so it stands by no project'),
    places: z
      .array(z.enum(PLUGIN_PLACES))
      .describe(
        'Where it stands: what the approved and the current plugin.yaml both name',
      ),
    placesOn: z
      .array(z.enum(PLUGIN_PLACES))
      .describe('What the current plugin.yaml names: how the switches stand'),
    schedule: PluginScheduleStandingSchema.nullable().describe(
      'When it runs by itself, or null for a plugin that never does',
    ),
    check: z
      .string()
      .nullable()
      .describe('The button Geniro offers as Check now, or null'),
    lastRun: PluginLastRunSchema.nullable().describe(
      'How its newest check went here, the schedule’s or the user’s',
    ),
    result: PluginRunResultSchema.nullable(),
    presses: z
      .array(PluginPressSchema)
      .describe(
        'The latest press of each button in this folder, running or ended, since the daemon started',
      ),
  })
  .meta({ id: 'PluginBlock' });
export type PluginBlock = z.infer<typeof PluginBlockSchema>;

export const PluginBlockListSchema = z.object({
  blocks: z.array(PluginBlockSchema),
  noFolder: z
    .object({ folder: z.string().nullable() })
    .optional()
    .describe(
      'For a chat of a server whose folder of this Mac is gone, or that never had one, and which plugins would stand by: none of them runs. Absent otherwise',
    ),
});
export type PluginBlockList = z.infer<typeof PluginBlockListSchema>;

export const PluginProjectBlocksSchema = z.object({
  blocks: z.array(PluginBlockSchema),
  folder: z.string().describe("The project's own folder, where commands run"),
  folderFound: z
    .boolean()
    .describe('False when the folder is gone: nothing runs'),
});
export type PluginProjectBlocks = z.infer<typeof PluginProjectBlocksSchema>;

export const PLUGIN_FILE_CHANGES = [
  'new',
  'changed',
  'removed',
  'unchanged',
] as const;

export const PluginFileEntrySchema = z
  .object({
    path: z.string(),
    size: z.number().int(),
    change: z
      .enum(PLUGIN_FILE_CHANGES)
      .describe('Against the copy the user approved'),
    kind: z.enum(['text', 'picture', 'other']),
    hidden: z
      .array(z.string())
      .describe(
        'The invisible or bidirectional characters the file holds, as U+202E',
      ),
  })
  .meta({ id: 'PluginFileEntry' });
export type PluginFileEntry = z.infer<typeof PluginFileEntrySchema>;

export const PluginSiteEntrySchema = z
  .object({
    site: z.string(),
    isNew: z.boolean().describe('Not in the copy the user approved'),
    plain: z.boolean().describe('Not encrypted'),
  })
  .meta({ id: 'PluginSiteEntry' });
export type PluginSiteEntry = z.infer<typeof PluginSiteEntrySchema>;

export const PluginDetailSchema = z.object({
  slug: z.string(),
  name: z.string().nullable().describe('Null when plugin.yaml does not read'),
  text: z.string().describe('The text of plugin.yaml'),
  approvedText: z.string().nullable(),
  hash: z.string(),
  state: z.enum(PLUGIN_STATES),
  error: z.string().nullable(),
  path: z.string().describe("plugin.yaml's absolute path"),
  files: z.array(PluginFileEntrySchema),
  sites: z.array(PluginSiteEntrySchema),
  hasPage: z.boolean(),
  hasSample: z.boolean().describe('Whether a preview has data to draw'),
  agent: PluginAgentSchema.nullable().describe(
    'The agent steps, or null for a plugin without one',
  ),
  schedule: PluginScheduleFileWireSchema.nullable(),
  message: z
    .string()
    .nullable()
    .describe('The title of the message it writes to the manager, or null'),
  records: z.number().int().describe('How many values it keeps'),
});
export type PluginDetail = z.infer<typeof PluginDetailSchema>;

export const PluginFileContentSchema = z.object({
  path: z.string(),
  text: z.string().nullable(),
  approvedText: z.string().nullable(),
  picture: z.string().nullable().describe('A data: address'),
  approvedPicture: z.string().nullable(),
});
export type PluginFileContent = z.infer<typeof PluginFileContentSchema>;

export const PluginFileQuerySchema = z.object({
  path: z.string().min(1).max(4096),
});
export const PluginProposalFileQuerySchema = PluginFileQuerySchema.extend({
  slug: z.string().regex(PLUGIN_SLUG_RE),
});

export const PluginPreviewSchema = z.object({
  id: z.string(),
  key: z
    .string()
    .nullable()
    .describe(
      "The preview page's key; null for a paired device, which asks for a picture instead",
    ),
  sample: z.unknown(),
});
export type PluginPreview = z.infer<typeof PluginPreviewSchema>;

export const PluginPictureRequestSchema = z.object({
  width: z.number().int().min(200).max(1600),
  theme: z.string().min(1).max(64),
});
export const PluginPictureSchema = z.object({
  png: z.string().describe('Base64'),
  height: z.number().int().describe("The page's height, CSS pixels"),
});
export type PluginPicture = z.infer<typeof PluginPictureSchema>;

export const PluginAdmitsQuerySchema = z.object({
  host: z.string().min(1).max(300),
  port: z.coerce.number().int().min(1).max(65_535),
});
export const PluginAdmitsSchema = z.object({ admitted: z.boolean() });

const placeFields = {
  runId: z.string().min(1).optional().describe('A thread: its folder'),
  projectId: z
    .string()
    .min(1)
    .optional()
    .describe('A project: its own folder, with no thread'),
  folder: z
    .string()
    .min(1)
    .optional()
    .describe('With projectId: the folder the user was shown'),
};

export const PluginRunRequestSchema = z.object({
  ...placeFields,
  force: z.boolean().optional(),
  summaryOnly: z.boolean().optional().describe('Answer without the data'),
});

export const PluginPressRequestSchema = z.object({
  ...placeFields,
  dataAt: z
    .string()
    .min(1)
    .describe('The `at` of the result the user saw when pressing'),
  item: z
    .number()
    .int()
    .min(0)
    .optional()
    .describe('The row pressed, counted from 0'),
  inputs: z
    .record(z.string(), z.string())
    .optional()
    .describe('The text of each field of the page the button names'),
});

/** Where a request asks for a plugin: a thread, or a project with the folder the client showed. */
export type PluginPlaceRequest = Pick<
  z.infer<typeof PluginRunRequestSchema>,
  'runId' | 'projectId' | 'folder'
>;

export const PluginProjectQuerySchema = z.object({
  summaryOnly: z.enum(['true', 'false']).optional(),
});

const checkedTools = z
  .array(z.string().max(1000))
  .max(PLUGIN_STEPS_MAX * PLUGIN_BUTTONS_MAX * PLUGIN_STEP_TOOLS_MAX)
  .describe(
    'The keys of the unmarked tools the user said only read, as `toolKey` of the step lists them',
  );

export const PluginApproveRequestSchema = z.object({
  hash: z.string().min(1),
  checkedTools: checkedTools.optional(),
});

export const PluginProposalToolsRequestSchema = z.object({ checkedTools });

export const PluginToolsRequestSchema = z.object({
  hash: z.string().min(1).describe('The version of the folder on screen'),
});

export const PluginCheckRequestSchema = z.object(placeFields);
export const PluginDeleteQuerySchema = z.object({
  dataId: z
    .string()
    .min(1)
    .optional()
    .describe('The kept values to delete too, as the user was shown them'),
});

/** The most characters the file editor may save as a plugin's file. */
export const PLUGIN_FILE_TEXT_MAX = 256 * 1024;

export const PluginFileSaveRequestSchema = z.object({
  text: z.string().min(1).max(PLUGIN_FILE_TEXT_MAX),
  baseHash: z
    .string()
    .min(1)
    .describe('The version of the folder the user opened in the editor'),
});

export const PluginPatchRequestSchema = z.object({
  enabled: z.boolean().optional(),
  folders: z
    .array(z.string().min(1).max(4096))
    .max(PLUGIN_FOLDERS_MAX)
    .optional(),
  places: z.array(z.enum(PLUGIN_PLACES)).max(PLUGIN_PLACES.length).optional(),
  schedule: z
    .object({
      on: z.boolean(),
      days: PluginScheduleDaysSchema,
      times: PluginScheduleTimesSchema,
    })
    .partial()
    .optional(),
  baseHash: z.string().min(1),
});

export const PluginSchedulesWaitingSchema = z.object({
  waiting: z
    .boolean()
    .describe('A switched-on schedule has a run ahead, so the daemon stays up'),
});

export const PluginRemovedSchema = z.object({ removed: z.boolean() });

/** `plugins_changed`: a plugin geniro wrote, or a button that started or ended; null slug for several at once. */
export interface PluginsChangedEvent {
  slug: string | null;
  /** A message the plugin has just written to the manager, for a notification: its name and how much it holds, never its words. */
  message?: { id: string; name: string; items: number };
}

/** What `save_plugin` is called with, read by its tool: the fields of a manifest, or a folder. */
export interface SavePluginInput {
  slug?: string;
  dir?: string;
  base?: string;
  name?: string;
  folders?: string[];
  refresh_minutes?: number;
  timeout_seconds?: number;
  command?: string;
  view?: Record<string, unknown>[];
  summary?: PluginSummaryFile;
  places?: PluginPlace[];
  buttons?: {
    id: string;
    command?: string;
    confirm?: boolean;
    timeout_minutes?: number;
    env?: Record<string, string>;
  }[];
  sample?: unknown;
}

export const PLUGIN_SAMPLE_MAX_CHARS = 256 * 1024;
