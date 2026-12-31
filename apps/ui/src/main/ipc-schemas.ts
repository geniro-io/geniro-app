import { isAbsolute } from 'node:path';

import { z } from 'zod';

import { ACCESS_KEY_NAME_MAX, ACCESS_KEY_RIGHTS } from '../shared/access-keys';
import {
  COMMIT_ADDRESS_MAX_LENGTH,
  COMMIT_ATTRIBUTION_MODES,
  COMMIT_MEMBER_PLACEHOLDER,
  COMMIT_TEMPLATE_MAX_LENGTH,
} from '../shared/commit-identity';
import {
  BROWSER_TAB_NAME_MAX,
  BROWSER_TAB_NAME_PATTERN,
  CHANGE_TEXTS_MAX,
  CLI_KINDS,
  type CliKind,
  hasControlCharacters,
  HISTORY_PAGE_SIZES,
  isReplyLanguage,
  MAX_AGENTS_AT_ONCE,
  MAX_AUTO_COMPACT_PERCENT,
  MAX_CONFIG_PROFILE_NAME,
  MAX_CONFIG_PROFILES,
  MAX_FAST_ACTION_NAME,
  MAX_FAST_ACTION_TEXT,
  MAX_FAST_ACTIONS,
  MAX_KEPT_SESSION_IDLE_MINUTES,
  MAX_KEPT_SESSION_LIMIT,
  MAX_PULL_REQUEST_CHANGES,
  MAX_PULL_REQUEST_REFS,
  MAX_RUN_CONFIG_NAME,
  MAX_RUN_CONFIG_PROMPT,
  MAX_RUN_CONFIGS,
  MIN_AUTO_COMPACT_PERCENT,
  MIN_KEPT_SESSION_IDLE_MINUTES,
  MIN_KEPT_SESSION_LIMIT,
  NOTIFICATION_EVENTS,
  type NotificationEvent,
  ONBOARDING_ROUTES,
  ONBOARDING_STEP_IDS,
  PRACTICE_STEP_IDS,
  PROFILE_COLORS,
  PULL_REQUEST_MERGE_METHODS,
  type RememberedPickKey,
  SEMANTIC_SEARCH_WINDOW_MAX_DAYS,
  SEMANTIC_SEARCH_WINDOW_MIN_DAYS,
  TERMINAL_MAX_COLS,
  TERMINAL_MAX_ROWS,
  TOOL_CALL_LOG_RETENTION_MAX_DAYS,
  UNSAVED_EDIT_NAME_MAX,
  UPDATE_CHANNELS,
} from '../shared/contracts';
import {
  DICTATION_WORD_MAX_CHARS,
  DICTATION_WORDS_MAX,
  VOICE_INPUT_LANGUAGES,
  VOICE_INPUT_MODES,
} from '../shared/dictation';
import {
  FOLDER_METHODS,
  MACHINE_ADDRESS_MAX,
  MACHINE_LINE_MAX,
  MACHINE_NAME_MAX,
  MAX_MACHINES,
  MAX_UNENDED_SIGN_INS,
  parseSshAddress,
} from '../shared/machines';
import { parsePullRequestUrl } from '../shared/pull-request-ref';
import { SEARCH_MODEL_FAILURE_REASONS } from '../shared/search-model';
import {
  hasShellCharacters,
  MAX_SHARE_DESTINATIONS,
  SHARE_BUCKET,
  SHARE_COMMAND_LINE_MAX,
  SHARE_COMMAND_LINES_MAX,
  SHARE_NAME_MAX,
  SHARE_PATTERN_MAX,
  SHARE_PATTERNS_MAX,
  SHARE_PREFIX,
  SHARE_PREFIX_MAX,
  SHARE_PROFILE,
  SHARE_REGION,
  startsShell,
} from '../shared/share-destination';
import { THEME_PREFERENCES } from '../shared/themes';
import { APP_SETTINGS_MASK } from './app-settings';
import { signInIdSchema } from './machines/machine-answers';

/**
 * Runtime validation for IPC payloads. The renderer is the only caller today,
 * but IPC input is untrusted by default (a compromised renderer, a future
 * frame), and some of it reaches privileged sinks — `cliPaths[kind]` becomes an
 * `execFile` target in cli-detect.ts, `projectFolder` is persisted. These
 * schemas are validated in the main process before any use.
 *
 * Kept main-side (not in shared/contracts.ts) on purpose: contracts.ts is
 * imported by the preload, which must stay dependency-free so its sandboxed
 * bundle pulls in nothing but `electron`.
 */

/**
 * A non-empty, absolute filesystem path. Bounded HERE rather than per-field, so
 * no persisted path can slip through unbounded; 1024 is generous against any
 * real `PATH_MAX`.
 */
const absolutePath = z
  .string()
  .min(1)
  .max(1024)
  .refine((p) => isAbsolute(p), 'must be an absolute path');

const cliKind = z.enum(CLI_KINDS as unknown as [CliKind, ...CliKind[]]);

const freeProse = z
  .string()
  .refine(
    (value) => !hasControlCharacters(value),
    'must not contain control characters',
  );

const memoryTriageFields = z.strictObject({
  agent: cliKind,
  configDir: absolutePath.nullable(),
  model: z.string().min(1).max(64).nullable(),
  effort: z.string().min(1).max(64).nullable(),
  contextWindow: z.string().min(1).max(64).nullable(),
  modelParameters: z.record(
    z.string().min(1).max(64),
    z.string().min(1).max(200),
  ),
});

const memoryTriageConfig = memoryTriageFields.nullable().optional();

// The saved agent, the approval and the auto-compact a manager starts with are
// optional in what is stored, so a choice saved before they existed still reads,
// as null.
const managerConfig = memoryTriageFields
  .extend({
    savedAgentId: z.string().min(1).max(200).nullable().default(null),
    approval: z.string().min(1).max(32).nullable().default(null),
    autoCompactPercent: z
      .number()
      .int()
      .min(MIN_AUTO_COMPACT_PERCENT)
      .max(MAX_AUTO_COMPACT_PERCENT)
      .nullable()
      .default(null),
  })
  .nullable()
  .optional();

/**
 * A git branch name. `git switch` takes this as an argv entry (no shell), so
 * the real risk is not injection but ARGUMENT injection: a name beginning with
 * `-` would be parsed as a flag. Git's own ref format forbids most of what is
 * rejected here anyway — this is the boundary that makes it true regardless of
 * what the renderer sends.
 *
 * Declared ABOVE `settingsPatchSchema`, which embeds it: `z.strictObject`
 * evaluates its shape immediately, so a reference to a `const` declared further
 * down is a temporal-dead-zone error at module load, not a type error.
 */
/**
 * One CLI kind, for a channel whose whole argument is which agent it is about.
 * The renderer is the untrusted side of this boundary, and this is what stops
 * an arbitrary string reaching a `Record<CliKind, string[]>` lookup as argv.
 */
export const cliKindSchema = cliKind;

export const configProfileNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(MAX_CONFIG_PROFILE_NAME);

/** How old a sign-in and install reading the caller will take; absent asks afresh. */
export const detectClisOptionsSchema = z.strictObject({
  maxAgeMs: z.number().int().min(0).max(3_600_000).optional(),
});

export const branchNameSchema = z
  .string()
  .min(1)
  .max(255)
  .refine((b) => !b.startsWith('-'), 'must not start with a dash')
  // The characters git itself forbids in a refname. A dash is NOT among them —
  // `feat/some-branch` is the common case; only a LEADING dash is the hazard.
  // eslint-disable-next-line no-control-regex -- control characters are precisely what a refname may not contain
  .refine((b) => !/[\s~^:?*[\\\u0000-\u001f\u007f]/.test(b), 'invalid refname')
  .refine((b) => !b.includes('..') && !b.includes('@{'), 'invalid refname');

/** The composer target: a CLI kind, `team:<slug>` for a library team, or `agent:<id>` for a saved agent. */
const chatTarget = z.union([
  cliKind,
  z
    .string()
    .max(128)
    .regex(/^(?:team|agent):.+/),
]);

/**
 * One saved new-chat setup (`RunConfig` in shared/contracts.ts).
 *
 * Every field is bounded rather than merely typed: these are persisted, and two
 * reach privileged sinks — `cwd` is handed to the daemon and to `git`, and
 * `branch` becomes an argv entry of `git switch`, so it reuses that channel's
 * own refname schema rather than a looser copy. The daemon-vocabulary fields
 * stay OPAQUE, like their single-value counterparts above.
 */
const runConfigSchema = z.strictObject({
  id: z.string().min(1).max(64),
  name: z.string().min(1).max(MAX_RUN_CONFIG_NAME),
  cwd: absolutePath,
  branch: branchNameSchema.nullable(),
  target: z.union([chatTarget, z.literal('project')]),
  model: z.string().min(1).max(64).nullable(),
  effort: z.string().min(1).max(64).nullable(),
  contextWindow: z.string().min(1).max(64).nullable(),
  modelParameters: z.record(
    z.string().min(1).max(64),
    z.string().min(1).max(200),
  ),
  approval: z.string().min(1).max(32).nullable(),
  configDir: absolutePath.nullable(),
  projectId: z.string().min(1).max(64).nullable().optional(),
  location: z.string().min(1).max(200).nullable().optional(),
  prompt: z.string().min(1).max(MAX_RUN_CONFIG_PROMPT).optional(),
});

/**
 * One fast action (`FastAction` in shared/contracts.ts).
 *
 * Bounded rather than merely typed, because these are persisted and the
 * description is written straight into a message box — a field with no ceiling
 * is a renderer bug away from a settings.json nothing can open. `strictObject`
 * is what keeps a stale entry from an older shape alive in the file: the read
 * path grades one entry at a time and drops what no longer parses.
 */
const fastActionSchema = z.strictObject({
  id: z.string().min(1).max(64),
  name: z.string().min(1).max(MAX_FAST_ACTION_NAME),
  description: z.string().min(1).max(MAX_FAST_ACTION_TEXT),
});

/**
 * One named agent configuration (`ConfigProfile` in shared/contracts.ts).
 *
 * `strictObject` and bounded, on the same terms as the fast action above: these
 * are persisted, the read path grades one entry at a time, and a field with no
 * ceiling is a renderer bug away from a settings.json nothing can open. The
 * COLOUR is enumerated rather than a bounded string — unlike the daemon
 * vocabularies elsewhere in this file, this palette is the app's own, so an
 * unknown value is a bug here rather than a version skew to tolerate.
 */
const configProfileSchema = z.strictObject({
  id: z.string().min(1).max(64),
  name: z.string().min(1).max(MAX_CONFIG_PROFILE_NAME),
  agent: cliKind,
  dir: absolutePath,
  color: z.enum(PROFILE_COLORS),
});

const machineNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(MACHINE_NAME_MAX)
  .refine((name) => !/\p{Cc}/u.test(name), 'must be one line');

const machineSchema = z.strictObject({
  id: z.uuid(),
  kind: z.literal('own-server').default('own-server'),
  name: machineNameSchema,
  address: z
    .string()
    .max(MACHINE_ADDRESS_MAX)
    .refine((address) => parseSshAddress(address) !== null),
  access: z
    .discriminatedUnion('by', [
      z.strictObject({ by: z.literal('user-ssh') }),
      z.strictObject({
        by: z.literal('geniro-key'),
        keyId: z.string().regex(/^[0-9a-f]{16}$/),
        hostKey: z.string().regex(/^[\w-]{43}$/),
      }),
    ])
    .default({ by: 'user-ssh' }),
  geniroId: z.string().min(1).max(64),
});

const unendedSignInSchema = z.strictObject({
  id: z.uuid(),
  signIn: signInIdSchema,
  machine: machineNameSchema,
  at: z.iso.datetime(),
});

export const unendedSignInIdSchema = unendedSignInSchema.shape.id;

export const typedPathSchema = z.string().trim().min(1).max(4096);

export const gitIdentitySchema = z.object({
  name: z.string().trim().min(1).max(500),
  email: z.string().trim().min(1).max(500),
});

export const machineIdSchema = machineSchema.shape.id;

export const accessKeyNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(ACCESS_KEY_NAME_MAX)
  .refine((name) => !/\p{Cc}/u.test(name), 'must be one line');
export const accessKeyRightSchema = z.enum(ACCESS_KEY_RIGHTS);
export const accessKeyIdSchema = z.uuid();

export const folderMethodSchema = z.enum(FOLDER_METHODS);
export const folderArgsSchema = z.array(z.unknown()).max(6);

/** What was pasted is judged by the provider, which has a sentence for a wrong one. */
export const addMachineSchema = z.strictObject({
  line: z.string().trim().min(1).max(MACHINE_LINE_MAX),
  address: z.string().trim().min(1).max(MACHINE_ADDRESS_MAX).nullable(),
});

export const renameMachineSchema = z.tuple([
  machineSchema.shape.id,
  machineNameSchema,
]);

const shareArgvSchema = z
  .array(z.string().min(1).max(SHARE_COMMAND_LINE_MAX))
  .min(1)
  .max(SHARE_COMMAND_LINES_MAX)
  .refine((tokens) => !tokens.some(hasShellCharacters), {
    message: 'a command token may not contain shell characters',
  })
  .refine((tokens) => !startsShell(tokens), {
    message: 'a destination command may not be a shell',
  });

const objectPrefixSchema = z
  .string()
  .max(SHARE_PREFIX_MAX)
  .regex(SHARE_PREFIX)
  .refine((value) => !value.split('/').includes('..'));

const bucketSchema = z.string().regex(SHARE_BUCKET);

/** A custom destination's sign-in: login argv and the output that means "signed out". */
export const shareSignInSchema = z.strictObject({
  login: shareArgvSchema.optional(),
  patterns: z
    .array(z.string().trim().min(1).max(SHARE_PATTERN_MAX))
    .max(SHARE_PATTERNS_MAX)
    .optional(),
});

const destinationBase = {
  id: z.string().min(1).max(64),
  name: z.string().trim().min(1).max(SHARE_NAME_MAX),
  linkBase: z
    .string()
    .url()
    .refine((value) => value.startsWith('https://'), {
      message: 'the link base must be an https URL',
    }),
};

/**
 * One share destination (`ShareDestination` in shared/contracts.ts).
 *
 * TWIN PARSER: `ShareDestinationSchema` in
 * `apps/daemon/src/v1/shares/shares.types.ts`. Restated rather than shared —
 * main imports no daemon source — and kept to the SAME limits, because a value
 * this accepts and the daemon refuses would leave sharing silently off.
 */
export const shareDestinationSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('gcs'),
    ...destinationBase,
    bucket: bucketSchema,
    prefix: objectPrefixSchema.optional(),
  }),
  z.strictObject({
    kind: z.literal('s3'),
    ...destinationBase,
    bucket: bucketSchema,
    prefix: objectPrefixSchema.optional(),
    profile: z.string().regex(SHARE_PROFILE).optional(),
    region: z.string().regex(SHARE_REGION).optional(),
  }),
  z.strictObject({
    kind: z.literal('command'),
    ...destinationBase,
    upload: shareArgvSchema,
    remove: shareArgvSchema,
    signIn: shareSignInSchema.optional(),
  }),
]);

/** Twin of `MAX_AUTO_REVOKE_DAYS` in `apps/daemon/src/v1/shares/shares.types.ts`. */
export const MAX_AUTO_REVOKE_DAYS = 3650;

export const autoRevokeAfterDaysSchema = z
  .number()
  .int()
  .min(1)
  .max(MAX_AUTO_REVOKE_DAYS)
  .nullable();

export const sharingSchema = z.strictObject({
  destinations: z.array(shareDestinationSchema).max(MAX_SHARE_DESTINATIONS),
  defaultDestinationId: z.string().min(1).max(64).nullable(),
  agentsMayShare: z.boolean(),
  autoRevokeAfterDays: autoRevokeAfterDaysSchema,
});

/**
 * TWIN PARSER: `MemoryConfigSchema` in `apps/daemon/src/v1/memory/memory.types.ts`
 * is this plus the top-level `memoryAutoForgetAfterDays` and
 * `memoryRemoveNotUseful`, pushed as `autoForgetAfterDays` and `removeNotUseful`.
 * `memory-config-push.ts` pushes them all together.
 */
const commitTemplate = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    // eslint-disable-next-line no-control-regex -- a newline here would start another trailer
    .refine((value) => !/[\u0000-\u001f\u007f]/.test(value), {
      message: 'must not contain control characters',
    });

const commitAddressTemplate = () =>
  commitTemplate(COMMIT_ADDRESS_MAX_LENGTH).refine(
    (value) => value.includes(COMMIT_MEMBER_PLACEHOLDER),
    { message: `must contain ${COMMIT_MEMBER_PLACEHOLDER}` },
  );

/** TWIN PARSER: `CommitAttributionSettingsSchema` in apps/daemon/src/v1/app-settings/app-settings.types.ts. */
export const commitAttributionSchema = z.strictObject({
  mode: z.enum(COMMIT_ATTRIBUTION_MODES),
  nameTemplate: commitTemplate(COMMIT_TEMPLATE_MAX_LENGTH),
  addressTemplate: commitAddressTemplate(),
  agentTrailer: z.boolean(),
});

export const memorySchema = z.strictObject({
  enabled: z.boolean(),
  agentWrites: z.enum(['active', 'pending']),
  nativeMemoryOff: z.boolean(),
});

/**
 * TWIN PARSER: the `bridges` of `GeniroToolsConfigSchema` in
 * `apps/daemon/src/v1/agents/chat.types.ts`, pushed with `geniroTools`.
 */
export const codeModeBridgesSchema = z.strictObject({
  files: z.boolean(),
  shell: z.boolean(),
  edits: z.boolean(),
});

export const semanticSearchSourcesSchema = z.strictObject({
  memory: z.boolean(),
  knowledge: z.boolean(),
  chats: z.boolean(),
});

export const semanticSearchSchema = z.strictObject({
  enabled: z.boolean(),
  sources: semanticSearchSourcesSchema,
  chatWindowDays: z
    .number()
    .int()
    .min(SEMANTIC_SEARCH_WINDOW_MIN_DAYS)
    .max(SEMANTIC_SEARCH_WINDOW_MAX_DAYS)
    .nullable(),
});

export const voiceInputSchema = z.strictObject({
  mode: z.enum(VOICE_INPUT_MODES),
  language: z.enum(VOICE_INPUT_LANGUAGES),
  microphoneId: z.string().min(1).max(500).nullable(),
  microphoneName: z.string().max(500).nullable(),
  words: z
    .array(z.string().trim().min(1).max(DICTATION_WORD_MAX_CHARS))
    .max(DICTATION_WORDS_MAX),
  projectWords: z.boolean(),
  sendAfterPause: z.boolean(),
});

/** The one boolean `setVoiceInputEnabled` takes. */
export const voiceInputEnabledSchema = z.boolean();

/** The one boolean `setSearchByMeaning` takes. */
export const searchByMeaningSchema = z.boolean();

export const searchModelFailureSchema = z.enum(SEARCH_MODEL_FAILURE_REASONS);

/**
 * One CLI and everything it runs with for a lessons reflection or its check.
 * TWIN PARSER: `LessonModelChoiceSchema` in `apps/daemon/src/v1/lessons/lessons.types.ts`.
 */
export const lessonChoiceSchema = z.strictObject({
  agent: cliKind,
  configDir: absolutePath.nullable(),
  model: z.string().min(1).max(200).nullable(),
  effort: z.string().min(1).max(50).nullable(),
  contextWindow: z.string().min(1).max(50).nullable(),
  modelParameters: z.record(z.string().max(100), z.string().max(200)),
});

/**
 * TWIN PARSER: `LessonsConfigSchema` in `apps/daemon/src/v1/lessons/lessons.types.ts`,
 * which `lessons-config-push.ts` pushes this to.
 */
export const lessonsSchema = z.strictObject({
  mode: z.enum(['off', 'auto']),
  reflector: lessonChoiceSchema.nullable(),
  checker: lessonChoiceSchema.nullable(),
});

/**
 * TWIN PARSER: `SuggestedRepliesConfigSchema` in
 * `apps/daemon/src/v1/suggested-replies/suggested-replies.types.ts`, which
 * `suggested-replies-config-push.ts` pushes this to; there `enabled` is settled
 * and `modelName` is left out.
 */
export const suggestedRepliesSchema = z.strictObject({
  enabled: z.boolean().nullable(),
  writer: z.enum(['chosen', 'thread', 'light']).nullable(),
  chosen: lessonChoiceSchema
    .pick({ agent: true, model: true, configDir: true })
    .extend({
      modelName: z.string().min(1).max(200).nullable().default(null),
      effort: lessonChoiceSchema.shape.effort.default(null),
      modelParameters: lessonChoiceSchema.shape.modelParameters.default({}),
    })
    .nullable(),
});

/** Twin of the day bound in `MemoryConfigSchema` (`apps/daemon/src/v1/memory/memory.types.ts`). */
const MAX_AUTO_FORGET_DAYS = 3650;

const autoForgetAfterDaysSchema = z
  .number()
  .int()
  .min(1)
  .max(MAX_AUTO_FORGET_DAYS)
  .nullable();

/**
 * TWIN PARSER: `KnowledgeConfigSchema` in `apps/daemon/src/v1/knowledge/knowledge.types.ts`,
 * which `knowledge-config-push.ts` pushes this to.
 */
export const knowledgeSchema = z.strictObject({
  enabled: z.boolean(),
  agentWrites: z.enum(['review', 'direct', 'off']),
});

const MIB = 1024 ** 2;
const GIB = 1024 ** 3;

export const notificationEventsSchema = z.strictObject({
  question: z.boolean(),
  approval: z.boolean(),
  decision: z.boolean(),
  finished: z.boolean(),
  failed: z.boolean(),
  monitor: z.boolean(),
  plugin: z.boolean(),
} satisfies Record<NotificationEvent, z.ZodBoolean>);

/**
 * TWIN PARSER: `ResourceAlertConfigSchema` in `apps/daemon/src/v1/agents/chat.types.ts`,
 * which `resource-alerts-config-push.ts` pushes this to.
 */
export const resourceAlertsSchema = z.strictObject({
  enabled: z.boolean(),
  threadMemoryBytes: z
    .number()
    .int()
    .min(256 * MIB)
    .max(1024 * GIB),
  growthBytesPerMinute: z
    .number()
    .int()
    .min(64 * MIB)
    .max(1024 * GIB),
  minFreeDiskBytes: z
    .number()
    .int()
    .min(256 * MIB)
    .max(1024 * GIB),
});

const daemonId = z.string().min(1).max(128);

const practiceSchema = z.strictObject({
  startedAt: z.iso.datetime().nullable(),
  steps: z.partialRecord(
    z.enum(PRACTICE_STEP_IDS),
    z.enum(['done', 'skipped']),
  ),
  sample: z.strictObject({
    folder: absolutePath.nullable(),
    runIds: z.array(daemonId).max(20),
    groupIds: z.array(daemonId).max(20),
    groupIdsAtStart: z.array(daemonId).max(100_000),
    projectId: daemonId.nullable(),
    configIds: z.array(daemonId).max(20),
    teamSlug: z.string().min(1).max(128).nullable(),
  }),
  outcome: z.enum(['open', 'removed', 'kept']),
  panelHidden: z.boolean(),
  offerShown: z.boolean(),
  chipRemoved: z.boolean().default(false),
});

/** Everything but `autoFix` is main's: `settings.ts` drops what a write says of it. */
export const pullRequestFixesSchema = z.strictObject({
  autoFix: z.boolean(),
  offSince: z.iso.datetime({ offset: true }).nullable(),
  followSince: z.iso.datetime({ offset: true }).nullable(),
  mergeMethods: z.record(z.string(), z.enum(PULL_REQUEST_MERGE_METHODS)),
});

/**
 * A `Partial<Settings>` patch. `strictObject` rejects unknown keys, so the
 * renderer can't write arbitrary fields into settings.json.
 */
export const settingsPatchSchema = z.strictObject({
  onboardingComplete: z.boolean().optional(),
  onboardingProgress: z
    .strictObject({
      step: z.enum(ONBOARDING_STEP_IDS),
      agent: cliKind.nullable(),
      route: z.enum(ONBOARDING_ROUTES),
      teamMethod: z.enum(['ai', 'example', 'graph', 'import']),
      brief: z.string().max(4000),
    })
    .nullable()
    .optional(),
  featureGuideShown: z.boolean().optional(),
  mcpMigrationOffered: z.boolean().optional(),
  mcpMigrationDismissed: z
    .array(z.string().min(1).max(200))
    .max(500)
    .optional(),
  practice: practiceSchema.optional(),
  projectFolder: absolutePath.nullable().optional(),
  recentFolders: z.array(absolutePath).max(10).optional(),
  // Per CLI, and sparse: a CLI with no entry is on its own default profile,
  // which is how the composer writes "no config directory" back.
  configDirs: z.partialRecord(cliKind, absolutePath).optional(),
  recentConfigDirs: z
    .partialRecord(cliKind, z.array(absolutePath).max(10))
    .optional(),
  // The user's saved new-chat setups. Hand-managed rather than auto-evicted, so
  // the cap is a guard against a renderer bug growing settings.json without
  // limit, set well above any plausible number of real configurations.
  runConfigs: z.array(runConfigSchema).max(MAX_RUN_CONFIGS).optional(),
  // The user's fast actions. Hand-managed rather than auto-evicted, so the cap
  // is a guard against a renderer bug growing settings.json without limit, set
  // well above any plausible number of real ones.
  fastActions: z.array(fastActionSchema).max(MAX_FAST_ACTIONS).optional(),
  // The user's named agent configurations. Hand-managed like the two above, so
  // the cap is the same kind of guard rather than a limit anyone will meet.
  configProfiles: z
    .array(configProfileSchema)
    .max(MAX_CONFIG_PROFILES)
    .optional(),
  machines: z.array(machineSchema).max(MAX_MACHINES).optional(),
  unendedSignIns: z
    .array(unendedSignInSchema)
    .max(MAX_UNENDED_SIGN_INS)
    .optional(),
  machineFiles: z.record(absolutePath, z.boolean()).optional(),
  lastChatTarget: chatTarget.nullable().optional(),
  // The daemon's ChatApprovalMode, kept OPAQUE here: its vocabulary belongs to
  // the daemon, and the main process holds no daemon shapes. Bounded so a
  // renderer bug can't grow settings.json without limit; the renderer checks
  // the value against the generated enum before it reaches a run.
  lastApprovalMode: z.string().min(1).max(32).nullable().optional(),
  // Model aliases are the CLIs' vocabulary, not ours — bounded, not enumerated,
  // so a CLI adding an alias needs no change here.
  lastModels: z.partialRecord(cliKind, z.string().min(1).max(64)).optional(),
  // Effort levels are likewise the CLIs' own vocabulary (claude accepts one
  // its --help does not even list), so they are bounded, never enumerated.
  lastEfforts: z.partialRecord(cliKind, z.string().min(1).max(64)).optional(),
  // Window sizes are the CLIs' own words too (`300k`, `1m`, `272k`), and
  // per MODEL rather than per CLI — bounded here, never enumerated.
  lastContextWindows: z
    .partialRecord(cliKind, z.string().min(1).max(64))
    .optional(),
  // The daemon's own bounds, twinned in contracts.ts, so a remembered threshold
  // can never be one the next chat create refuses.
  lastAutoCompactPercent: z
    .number()
    .int()
    .min(MIN_AUTO_COMPACT_PERCENT)
    .max(MAX_AUTO_COMPACT_PERCENT)
    .nullable()
    .optional(),
  lastAnalysisConfig: z
    .strictObject({
      agent: cliKind,
      configDir: absolutePath.nullable(),
      model: z.string().min(1).max(64).nullable(),
      effort: z.string().min(1).max(64).nullable(),
      // These four are defaulted, so a choice saved before they were part of it
      // still reads (a missing mode as auto-approve) rather than being dropped whole.
      contextWindow: z.string().min(1).max(64).nullable().default(null),
      autoCompactPercent: z
        .number()
        .int()
        .min(MIN_AUTO_COMPACT_PERCENT)
        .max(MAX_AUTO_COMPACT_PERCENT)
        .nullable()
        .default(null),
      modelParameters: z
        .record(z.string().min(1).max(64), z.string().min(1).max(200))
        .default({}),
      approval: z.string().min(1).max(32).nullable().default(null),
    })
    .nullable()
    .optional(),
  lastChangeChatApproval: z.string().min(1).max(32).nullable().optional(),
  lastMemoryTriage: memoryTriageConfig,
  lastBackgroundChoice: memoryTriageConfig,
  lastManagerConfig: managerConfig,
  // The OTHER model settings, per CLI, as `{parameterId: value}`. Both halves
  // are the CLI's own words (`optimize_for` → `balanced`), so both are bounded
  // and neither is enumerated — this app holds no vocabulary for them at all.
  lastModelParameters: z
    .partialRecord(
      cliKind,
      z.record(z.string().min(1).max(64), z.string().min(1).max(200)),
    )
    .optional(),
  // partialRecord, not record: in zod v4 z.record over an enum key is
  // exhaustive (would require every CliKind present); cliPaths is sparse.
  cliPaths: z.partialRecord(cliKind, absolutePath).optional(),
  checkForUpdates: z.boolean().optional(),
  updateChannel: z.enum(UPDATE_CHANNELS).optional(),
  sidebarCollapsed: z.boolean().optional(),
  notificationsEnabled: z.boolean().optional(),
  notificationEvents: notificationEventsSchema.optional(),
  dockBadge: z.boolean().optional(),
  remoteAccessEnabled: z.boolean().optional(),
  sharing: sharingSchema.optional(),
  memory: memorySchema.optional(),
  commitAttribution: commitAttributionSchema.optional(),
  lessons: lessonsSchema.optional(),
  suggestedReplies: suggestedRepliesSchema.optional(),
  knowledge: knowledgeSchema.optional(),
  semanticSearch: semanticSearchSchema.optional(),
  voiceInput: voiceInputSchema.optional(),
  resourceAlerts: resourceAlertsSchema.optional(),
  pullRequests: pullRequestFixesSchema.optional(),
  // The retention window, or null for "keep the archive". Bounded to exactly
  // what the daemon's own schema accepts, so a value this side lets through can
  // never be one that route refuses — and NULLABLE rather than absent, because
  // absent means "this patch does not mention it" while null is the user
  // switching the sweep off, and those must not be the same write.
  archiveRetentionDays: z.number().int().min(1).max(3650).nullable().optional(),
  // The tool log's retention, bounded to what the daemon's route accepts;
  // null keeps the log forever, absent leaves it as it is.
  toolCallLogRetentionDays: z
    .number()
    .int()
    .min(1)
    .max(TOOL_CALL_LOG_RETENTION_MAX_DAYS)
    .nullable()
    .optional(),
  // The auto-forget window, bounded and nullable like the retention window
  // above: null switches the daemon's sweep off, absent leaves it as it is.
  memoryAutoForgetAfterDays: autoForgetAfterDaysSchema.optional(),
  // Forgets an entry more threads marked not useful than helped; absent leaves it as it is.
  memoryRemoveNotUseful: z.boolean().optional(),
  // ENUMERATED, like `theme`: a size outside the list is one the screen never
  // offered, and a file written by another build falls back to the default.
  historyPageSize: z.literal(HISTORY_PAGE_SIZES).optional(),
  lastSeenChangelogVersion: z
    .string()
    .regex(/^\d{1,9}\.\d{1,9}\.\d{1,9}$/)
    .nullable()
    .optional(),
  // Bounded to exactly what the daemon's `KeptSessionConfigSchema` accepts, so
  // a value this side lets through is never one the push is refused for.
  keptSessionIdleMinutes: z
    .number()
    .int()
    .min(MIN_KEPT_SESSION_IDLE_MINUTES)
    .max(MAX_KEPT_SESSION_IDLE_MINUTES)
    .optional(),
  keptSessionLimit: z
    .number()
    .int()
    .min(MIN_KEPT_SESSION_LIMIT)
    .max(MAX_KEPT_SESSION_LIMIT)
    .nullable()
    .optional(),
  agentsAtOnce: z
    .number()
    .int()
    .min(1)
    .max(MAX_AGENTS_AT_ONCE)
    .nullable()
    .optional(),
  preventSleepWhileWorking: z.boolean().optional(),
  // Each CLI's own switches (`AdapterConfig.options` in the daemon), as
  // `{optionId: on}`. The ids are the CLI's, published on the capabilities
  // wire, so this side bounds them and enumerates none.
  agentOptions: z
    .partialRecord(cliKind, z.record(z.string().min(1).max(128), z.boolean()))
    .optional(),
  // The tools mode every agent is given; the daemon's `GeniroToolsModeSchema` in chat.types.ts is its twin.
  geniroTools: z.enum(['code', 'classic']).optional(),
  codeModeBridges: codeModeBridgesSchema.optional(),
  collapseToolSteps: z.boolean().optional(),
  // The user's own prose — no length limit, but screened for CONTROL
  // CHARACTERS: the value ends up in a spawned CLI's argv, node rejects a NUL
  // there synchronously, and the daemon refuses the whole range at its own
  // edge.
  //
  // The check is mirrored here rather than left to the daemon because this
  // is the WRITE the user makes. A value stored here and refused there turns
  // one invisible pasted character (Word and Notes emit U+000B for a soft line
  // break) into a 400 on every new chat and team run, surfacing in the
  // composer with nothing pointing back at the settings box holding it.
  customInstructions: freeProse.optional(),
  commandCenterInstructions: freeProse.optional(),
  // Checked for the same reason, against the daemon's own twin.
  replyLanguage: z
    .string()
    .refine(
      isReplyLanguage,
      'must be one short line, without control, invisible or bidirectional characters',
    )
    .optional(),
  // ENUMERATED, unlike the CLI-vocabulary fields above, because this
  // vocabulary is the app's own: a theme is a file this repo ships, so a value
  // outside the list names nothing that can be painted. `THEME_PREFERENCES` is
  // the same tuple the picker is built from, so the two cannot drift.
  theme: z.enum(THEME_PREFERENCES).optional(),
  // Nullable, not just optional: `null` is the "unchosen, resolve per build"
  // state, and it must be writable so a user can hand the choice back.
  daemonInspect: z.boolean().nullable().optional(),
});

/**
 * A {@link settingsPatchSchema} patch whose nested setting objects
 * (`NESTED_SETTINGS_KEYS`) carry only the fields they change.
 */
export const settingsDeepPatchSchema = settingsPatchSchema.extend({
  codeModeBridges: codeModeBridgesSchema.partial().optional(),
  memory: memorySchema.partial().optional(),
  commitAttribution: commitAttributionSchema.partial().optional(),
  knowledge: knowledgeSchema.partial().optional(),
  lessons: lessonsSchema.partial().optional(),
  suggestedReplies: suggestedRepliesSchema.partial().optional(),
  resourceAlerts: resourceAlertsSchema.partial().optional(),
  notificationEvents: notificationEventsSchema.partial().optional(),
  pullRequests: pullRequestFixesSchema.partial().optional(),
  sharing: sharingSchema.partial().optional(),
  practice: practiceSchema
    .partial()
    .extend({ chipRemoved: z.boolean().optional() })
    .optional(),
});

/** The fields an agent's settings card may patch: the app-settings copy's whitelist. */
export const appSettingsPatchSchema = settingsPatchSchema
  .pick(APP_SETTINGS_MASK)
  .strict();

const conditionalPatchSchema = appSettingsPatchSchema.extend(
  settingsPatchSchema.pick({
    configDirs: true,
    recentConfigDirs: true,
    lastModels: true,
    lastEfforts: true,
    lastContextWindows: true,
    lastModelParameters: true,
  } satisfies Record<RememberedPickKey, true>).shape,
);

/**
 * A write main makes only while the patched fields still hold `expected`: a
 * settings card's Apply, or the app's own edit of a list or a remembered pick.
 */
export const settingsChangeSchema = z.strictObject({
  patch: conditionalPatchSchema,
  expected: conditionalPatchSchema,
});

/**
 * Any C0 or DEL control character — the bar for a FILE NAME.
 *
 * Stricter than {@link hasControlCharacters}, which this schema module uses for
 * prose (a settings box, where a tab or a newline is ordinary text and must be
 * allowed through). A file name carries neither, and one of them reaching
 * `showSaveDialog`'s `defaultPath` puts a value this process cannot see rendered
 * into a native panel it does not paint.
 *
 * A code-point scan rather than a regex, for the two reasons the sibling states:
 * raw bytes in the source make git classify the file as binary and the
 * `pre-commit` hook refuses it, and the escapes trip eslint's `no-control-regex`.
 */
function hasFilenameControlCharacters(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) {
      return true;
    }
  }
  return false;
}

/** A directory a git command may run in. */
export const gitDirSchema = absolutePath;

export const projectCodeOnBranchSchema = z.boolean().optional();

/**
 * Where the folder picker OPENS: the folder the field already holds, or
 * nothing. It only positions a native dialog, so the handler IGNORES a value
 * that fails this rather than refusing the press — a refusal would leave the
 * control that opens the picker dead.
 */
export const pickFolderStartSchema = absolutePath.optional();

/**
 * A task id on its way into a BRANCH NAME and a directory name.
 *
 * Held to the id alphabet rather than to "a non-blank string", because this
 * value becomes both a git ref (`geniro/task-<id>`) and a path segment under
 * the userData dir. The daemon mints these as UUIDs; anything carrying a
 * slash, a dot-dot or whitespace is not one and has no business reaching
 * either use. This is a different process validating input it may not assume
 * anyone else checked.
 */
export const taskIdSchema = z
  .string()
  .regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/);

/**
 * One name directly inside the data folder (or its worktrees directory), on
 * its way into a `join` and a delete: one segment, never `.`, `..`, a
 * separator or a NUL, so it cannot name anything outside the directory.
 */
export const storageEntryNameSchema = z
  .string()
  .min(1)
  .max(255)
  .refine(
    (name) =>
      name !== '.' &&
      name !== '..' &&
      !name.includes('/') &&
      !name.includes('\u0000'),
    'not a single file name',
  );

/** The daemon's `unclaimed` names, handed on by the renderer. */
export const storageEntryNamesSchema = z
  .array(storageEntryNameSchema)
  .max(2000);

/**
 * TWIN: `TASK_RUN_PROMPT_MAX` in `apps/daemon/src/v1/tasks/tasks.types.ts`,
 * the longest note a Run press may carry. Change one and change the other.
 */
export const MAX_RUN_PRESS_PROMPT_CHARS = 20_000;

/**
 * A Run press on a board card: the card, the column the presser saw it in (the
 * daemon's vocabulary, held opaque), and what they typed. No folder: main reads
 * the card's own from the daemon.
 */
export const cardPressSchema = z.object({
  taskId: taskIdSchema,
  from: z.string().min(1).max(64),
  prompt: z.string().max(MAX_RUN_PRESS_PROMPT_CHARS).optional(),
  confirmed: z.boolean().optional(),
});

export const epicPressSchema = z.object({
  epicId: taskIdSchema,
  kind: z.enum(['plan', 'check']),
});

/**
 * A commit id on its way to `git` as an ARGUMENT.
 *
 * Held to the exact shape `rev-parse` prints rather than merely to "a string":
 * a revision expression is a small language (`@{upstream}`, `HEAD~3`, `:/text`),
 * and the only thing this channel has any business resolving is a commit the app
 * itself stamped. It is the same bound the daemon puts on the column
 * (`createChatSchema`), stated again here because this is a different process
 * validating input it may not assume anyone else checked.
 */
export const commitShaSchema = z.string().regex(/^[0-9a-f]{40}$/);

/**
 * `readFileLines`' request. Its shape only: a path outside the repository, a
 * range too long and a sha that is not one are answered by the reader with a
 * reason, not thrown.
 */
export const fileLinesRequestSchema = z.object({
  dir: gitDirSchema,
  path: z.string(),
  at: z.union([z.literal('worktree'), z.object({ sha: z.string() })]),
  from: z.number().int(),
  to: z.number().int(),
});

/** An instant as epoch milliseconds — `listWorktrees`' thread start. */
export const epochMsSchema = z.number().int().nonnegative();

/**
 * The pull requests and merge requests a thread opened, as the renderer asks
 * about them.
 *
 * Shape-validated rather than trusted because `owner`, `repo`, `url` and the
 * host and path become ARGV for `gh` and `glab`. The URL is parsed by the same
 * parser the daemon captures with, which refuses a leading dash anywhere in the
 * host or path and any URL that is not a github.com pull request or a
 * `/-/merge_requests/N` one; every other field must then AGREE with that parse,
 * so nothing reaches a command that the URL does not itself say.
 */
export const pullRequestRefSchema = z
  .object({
    owner: z.string().min(1).max(500),
    repo: z.string().min(1).max(100),
    number: z.number().int().positive(),
    url: z.string().max(2048),
    kind: z.enum(['github', 'gitlab']).optional(),
    host: z.string().max(300).optional(),
    path: z.string().max(600).optional(),
  })
  .refine((row) => {
    const parsed = parsePullRequestUrl(row.url);
    return (
      parsed !== null &&
      parsed.owner === row.owner &&
      parsed.repo === row.repo &&
      parsed.number === row.number &&
      (row.kind === undefined || row.kind === parsed.kind) &&
      (row.host === undefined || row.host.toLowerCase() === parsed.host) &&
      (row.path === undefined || row.path === parsed.path)
    );
  }, 'must be a github.com pull request or a merge request URL its fields agree with');

/** `mergePullRequest`'s argument: the ref, the commit and the choices become argv of the merge itself. */
export const pullRequestMergeRequestSchema = z.strictObject({
  ref: pullRequestRefSchema,
  runId: z.string().min(1).max(200),
  account: z.string().min(1).max(100).nullable(),
  headSha: z.string().regex(/^[0-9a-f]{40,64}$/u),
  base: z.string().min(1).max(1000),
  choice: z.union([
    z.strictObject({ method: z.enum(PULL_REQUEST_MERGE_METHODS) }),
    z.strictObject({ squash: z.boolean() }),
  ]),
  skipReview: z.boolean(),
});

export const pullRequestRefsSchema = z
  .array(pullRequestRefSchema)
  .max(MAX_PULL_REQUEST_REFS);

export const pullRequestChangesRefsSchema = z
  .array(pullRequestRefSchema)
  .max(MAX_PULL_REQUEST_CHANGES);

const changesPullRequestSegment = z.string().regex(/^[A-Za-z0-9_.][\w.-]*$/u);

const changesPullRequestSchema = z.object({
  repository: z.string().refine((value) => {
    const segments = value.split('/');
    return (
      segments.length >= 2 &&
      segments.every(
        (part) => changesPullRequestSegment.safeParse(part).success,
      )
    );
  }, 'must be owner/repo or a GitLab group path'),
  headRefName: branchNameSchema,
  headRefOid: commitShaSchema.optional(),
  baseRefName: branchNameSchema,
  state: z.enum(['open', 'merged', 'closed']).optional(),
});

/** Every pull request of a long thread, merged ones included. */
const MAX_CHANGES_PULL_REQUESTS = 500;

/**
 * The thread's pull requests, for `getThreadChanges`. Row by row, because a list that
 * refused as a whole would cost the read itself, and the rows are only a better
 * base than the default branch.
 */
export const changesPullRequestsSchema = z
  .array(z.unknown())
  .transform((rows) =>
    rows
      .flatMap((row) => {
        const parsed = changesPullRequestSchema.safeParse(row);
        return parsed.success ? [parsed.data] : [];
      })
      .slice(0, MAX_CHANGES_PULL_REQUESTS),
  );

export const threadChangesRequestSchema = z.object({
  runId: z.string().min(1).max(200),
  pullRequests: changesPullRequestsSchema,
});

export const changeTextRequestSchema = z.object({
  runId: z.string().min(1).max(200),
  folder: gitDirSchema,
  files: z
    .array(
      z.object({
        path: z.string().min(1).max(4096),
        hash: z.string().min(1).max(64),
        status: z.enum([
          'added',
          'modified',
          'deleted',
          'renamed',
          'copied',
          'untracked',
        ]),
      }),
    )
    .max(CHANGE_TEXTS_MAX),
});

/**
 * A file the renderer asks to be revealed in Finder.
 *
 * Shape only — an absolute path. Being inside the daemon's log directory is
 * the SECURITY check and lives in `revealPath`, where the boundary it is
 * compared against is resolved: a schema cannot know where that directory is,
 * and one that pretended to would give a false sense of where the gate is.
 */
export const revealPathSchema = absolutePath;

/**
 * A folder or file an agent named, from its page's button or a chat link. Shape only: what may happen to
 * it — open a plain folder, reveal anything else — is `showInFinder`'s call.
 */
export const finderPathSchema = absolutePath;

/** A terminal tab's id — minted by the renderer, so held to a UUID's shape. */
export const terminalIdSchema = z.uuid();

const terminalCols = z.number().int().min(1).max(TERMINAL_MAX_COLS);
const terminalRows = z.number().int().min(1).max(TERMINAL_MAX_ROWS);

/**
 * One tab's shell. No command and no env: the program is always the user's
 * own login shell, so what arrives here only says WHERE it starts.
 */
export const terminalCreateSchema = z.strictObject({
  id: terminalIdSchema,
  machine: machineIdSchema.optional(),
  cwd: absolutePath.optional(),
  cols: terminalCols,
  rows: terminalRows,
});

/** Bounded so one IPC message cannot carry an unbounded paste. */
export const terminalWriteDataSchema = z.string().max(1_000_000);
export const terminalColsSchema = terminalCols;
/** One acknowledged batch — never more than a flushed batch could hold. */
export const terminalAckCharsSchema = z.number().int().min(0).max(10_000_000);
/** The id a quit-time flush was asked under — main makes it, so only its size is bounded. */
export const lineFlushRequestIdSchema = z.string().min(1).max(64);
/** The documents a window could not save, by the name the quit's question shows. */
export const unsavedEditsSchema = z
  .array(z.string().max(UNSAVED_EDIT_NAME_MAX))
  .max(20);
export const terminalRowsSchema = terminalRows;

/**
 * A chat export on its way to disk: the file name to suggest, and BOTH
 * renderings of the document.
 *
 * The NAME is held to a bare filename, and that is the whole of the validation
 * here — it is the field that reaches a PATH (`showSaveDialog`'s `defaultPath`),
 * so a separator or a `..` in it would open the dialog somewhere the user did
 * not ask to be. Control characters go with them: the value is drawn in a native
 * dialog this process does not paint. It carries no extension: main appends the
 * one matching the filter it opens on (`save-chat-export.ts`).
 *
 * Two documents rather than one because the FORMAT is chosen in the save panel,
 * which only main can read — see that file for why the alternatives are worse.
 * Both are bounded in SHAPE and deliberately not in LENGTH, which is the one
 * departure from this module's own rule: they are this app's own export
 * document, already materialized in renderer memory to be sent, and their
 * destination is a path the USER picked in a native dialog — so a cap would buy
 * no safety and would refuse exactly the long conversations the feature exists
 * for (a real transcript runs to tens of megabytes).
 */
/**
 * A bare file name on its way to a save panel — shared by every save channel,
 * because the thing being guarded is the same on all of them: this is the field
 * that reaches a PATH (`showSaveDialog`'s `defaultPath`), so a separator or a
 * `..` in it would open the dialog somewhere the user did not ask to be.
 *
 * It carries no extension: main appends the one matching the filter it opens
 * on, so the name the panel shows and the format it is set to cannot disagree.
 */
export const saveFileNameSchema = z
  .string()
  .min(1)
  .max(255)
  .refine((name) => !name.includes('/') && !name.includes('\\'), {
    message: 'must be a bare file name, not a path',
  })
  .refine((name) => name !== '.' && name !== '..', {
    message: 'must name a file',
  })
  // Its OWN screen rather than `hasControlCharacters`, which was written for
  // PROSE and therefore whitelists tab, newline and carriage return — legal in
  // a settings box, not in a file name that reaches `showSaveDialog`'s
  // `defaultPath`. The predicate is a code-point scan for the same two reasons
  // that one gives: a raw byte in the source makes git treat the file as
  // binary, and the escape trips eslint's `no-control-regex`.
  .refine((name) => !hasFilenameControlCharacters(name), {
    message: 'must not contain control characters',
  });

export const chatExportSaveSchema = z.strictObject({
  suggestedName: saveFileNameSchema,
  json: z.string(),
  markdown: z.string(),
});

/**
 * A published artifact on its way to disk: the name to suggest and the one
 * document.
 *
 * ONE rendering where the chat export carries two, because there is no format
 * to choose — an artifact is the HTML the agent wrote. The body is bounded in
 * SHAPE and deliberately not in LENGTH, on `chatExportSaveSchema`'s reasoning:
 * it is this app's own document, already in renderer memory to be sent, bound
 * for a path the USER picked in a native dialog, and the daemon has already
 * held it to `MAX_ARTIFACT_HTML_BYTES` on the way in.
 */
export const artifactSaveSchema = z.strictObject({
  suggestedName: saveFileNameSchema,
  html: z.string(),
});

/**
 * The shared-memory export on its way to disk: the Markdown the daemon
 * rendered. No name field — main composes the suggested name itself, so nothing
 * the renderer sends reaches the dialog's path. Unbounded, like the artifact
 * save: the memory holds as many entries as were saved or imported.
 */
export const memoryExportSaveSchema = z.string();

/** A knowledge export on its way to disk, under a name the daemon composed. */
export const knowledgeExportSaveSchema = z.strictObject({
  suggestedName: saveFileNameSchema,
  markdown: z.string(),
});
export type KnowledgeExportSave = z.infer<typeof knowledgeExportSaveSchema>;

/**
 * One system notification the renderer asks main to post.
 *
 * Bounded rather than merely typed, because both strings land in an OS surface
 * this process does not draw and cannot clip: a title is a thread's own name
 * (which the user typed) and a body is composed from it. The lengths are what
 * macOS will show anyway — a longer one is truncated by the notification
 * centre, so nothing is lost by refusing it here, and a renderer that has been
 * tampered with cannot hand the window server a megabyte.
 */
export const notificationSchema = z
  .strictObject({
    kind: z.enum([
      ...NOTIFICATION_EVENTS,
      'share-sign-in',
      'resource-alert',
      'lessons',
      'scheduled-missed',
      'scheduled-paused',
    ]),
    runId: z.string().max(128),
    scheduleId: z.string().min(1).max(128).optional(),
    title: z.string().min(1).max(120),
    body: z.string().max(240),
    retractable: z.boolean().optional(),
    watched: z.literal(true).optional(),
  })
  .refine(
    (notification) =>
      notification.runId !== '' ||
      notification.kind === 'resource-alert' ||
      notification.kind === 'plugin' ||
      isScheduleNotification(notification.kind),
    {
      message:
        'only a resource alert, a plugin or a schedule banner may name no thread',
      path: ['runId'],
    },
  )
  .refine(
    (notification) =>
      isScheduleNotification(notification.kind) ===
      (notification.scheduleId !== undefined),
    {
      message: 'a schedule banner names its schedule, and only it does',
      path: ['scheduleId'],
    },
  );

function isScheduleNotification(kind: string): boolean {
  return kind === 'scheduled-missed' || kind === 'scheduled-paused';
}

/** How many cards wait on the user, drawn on the Dock icon. */
export const dockBadgeSchema = z.number().int().min(0);

/** The run whose retractable banner is withdrawn — bounded like a post's. */
export const retractNotificationSchema = z.string().min(1).max(128);

/** Onboarding payload committed in a single IPC call. */
export const onboardingInputSchema = z.strictObject({
  lastChatTarget: cliKind.optional(),
  // Per-agent binary overrides; each becomes an `execFile` target in
  // cli-detect.ts, so it must be a validated absolute path.
  cliPaths: z.partialRecord(cliKind, absolutePath).optional(),
});

/**
 * The handoff invocation, as DATA — a command, its arguments and a folder,
 * never a shell string. The main process writes them into a script it quotes
 * itself, so a renderer that has been tampered with cannot append a second
 * command to a line.
 */
export const openTerminalSchema = z.strictObject({
  machine: machineIdSchema.optional(),
  command: z.string().min(1),
  args: z.array(z.string()),
  cwd: absolutePath,
  /**
   * Env for that one invocation (the run's config directory). Validated in
   * SHAPE only — the daemon composed it and owns which vars mean what — but
   * bounded, since these become assignments in a script this process writes.
   *
   * The NAME is held to a shell identifier, not merely to a length. It is the
   * one field on this channel that reaches the generated script UNQUOTED (twice:
   * `NAME=value` and `export NAME`), because quoting an assignment's left side
   * would make the shell hunt for a command called `NAME=value`. A length bound
   * alone admitted a newline, so `A=1\nrm -rf …` was a well-formed name — and
   * the point of this schema is a renderer that has been tampered with.
   */
  env: z
    .record(
      z.string().regex(/^[A-Za-z_][A-Za-z0-9_]{0,63}$/),
      z.string().max(4096),
    )
    .optional(),
});

export const browserRunIdSchema = z.string().min(1).max(128);
export const browserTabIdSchema = z.string().min(1).max(128);
export const browserAddressSchema = z.string().max(8192);
export const browserOpenUrlSchema = browserAddressSchema.nullable();
export const browserHistoryActionSchema = z.enum([
  'back',
  'forward',
  'reload',
  'stop',
]);
export const browserTabActionSchema = z.enum([
  'devtools',
  'clearCookies',
  'openExternal',
  'copyUrl',
]);
export const browserPopOutTitleSchema = z.string().max(256);

export const browserTabLabelSchema = z.strictObject({
  name: z
    .string()
    .max(BROWSER_TAB_NAME_MAX)
    .regex(BROWSER_TAB_NAME_PATTERN)
    .nullable()
    .optional(),
  color: z.enum(PROFILE_COLORS).nullable().optional(),
});

const browserLength = z.number().finite().min(0).max(100_000);
export const browserBoundsSchema = z
  .strictObject({
    x: browserLength,
    y: browserLength,
    width: browserLength,
    height: browserLength,
    aside: z.boolean().optional(),
  })
  .nullable();

export const browserCredentialsSchema = z
  .strictObject({
    username: z.string().max(1024),
    password: z.string().max(4096),
  })
  .nullable();
