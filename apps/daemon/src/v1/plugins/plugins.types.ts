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

export const PluginButtonFileSchema = z
  .object({
    id: z.string().regex(PLUGIN_BUTTON_ID_RE, 'letters, digits, - and _ only'),
    command: oneLine(PLUGIN_COMMAND_MAX),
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
  /** The version without `places`: while it stands, a result and a page stay good. */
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

export const PluginButtonWireSchema = z
  .object({
    id: z.string(),
    command: z.string(),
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

export const PluginApproveRequestSchema = z.object({
  hash: z.string().min(1),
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
  baseHash: z.string().min(1),
});

export const PluginRemovedSchema = z.object({ removed: z.boolean() });

/** `plugins_changed`: a plugin geniro wrote, or a button that started or ended; null slug for several at once. */
export interface PluginsChangedEvent {
  slug: string | null;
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
    command: string;
    confirm?: boolean;
    timeout_minutes?: number;
    env?: Record<string, string>;
  }[];
  sample?: unknown;
}

export const PLUGIN_SAMPLE_MAX_CHARS = 256 * 1024;
