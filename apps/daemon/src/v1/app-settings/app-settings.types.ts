import { isAbsolute } from 'node:path';

import { z } from 'zod';

import {
  CodeModeBridgesSchema,
  CustomInstructionsSchema,
  GeniroToolsModeSchema,
  MAX_KEPT_SESSION_IDLE_MINUTES,
  MAX_KEPT_SESSION_LIMIT,
  MIN_KEPT_SESSION_IDLE_MINUTES,
  MIN_KEPT_SESSION_LIMIT,
  PullRequestFixConfigSchema,
  REPLY_LANGUAGE_MAX_LENGTH,
  ReplyLanguageSchema,
} from '../agents/chat.types';
import {
  COMMIT_ADDRESS_MAX_LENGTH,
  COMMIT_ATTRIBUTION_MODES,
  COMMIT_MEMBER_PLACEHOLDER,
  COMMIT_TEMPLATE_MAX_LENGTH,
} from '../agents/utils/commit-identity';
import { AgentKind } from '../runs/runs.types';
import { SuggestedRepliesConfigSchema } from '../suggested-replies/suggested-replies.types';

/**
 * The settings an agent reads and changes through a card: the copy the app
 * pushes (`PUT /v1/app-settings/snapshot`) and the patch `save_settings` takes.
 *
 * TWIN PARSER: `apps/ui/src/main/app-settings.ts` (`APP_SETTINGS_MASK`) and
 * `apps/ui/src/main/ipc-schemas.ts` (`appSettingsPatchSchema`), and the bounds
 * of `apps/ui/src/shared/contracts.ts` (`MAX_RUN_CONFIGS`, …) and
 * `apps/ui/src/shared/themes.ts`. A change to one side is made on the other.
 */

export const APP_SETTINGS_FIELDS = [
  'runConfigs',
  'fastActions',
  'configProfiles',
  'customInstructions',
  'replyLanguage',
  'theme',
  'commandCenterInstructions',
  'memory',
  'knowledge',
  'lessons',
  'keptSessionIdleMinutes',
  'keptSessionLimit',
  'agentsAtOnce',
  'semanticSearch',
  'commitAttribution',
] as const;

export type AppSettingsField = (typeof APP_SETTINGS_FIELDS)[number];

/** The keys the phone may not set (main's `REMOTE_REFUSED_SETTINGS_KEYS`). */
export const REMOTE_REFUSED_SETTINGS_KEYS: readonly string[] = [
  'cliPaths',
  'daemonInspect',
  'lessons',
  'memoryAutoForgetAfterDays',
  'memoryRemoveNotUseful',
  'resourceAlerts',
  'semanticSearch',
  'sharing',
  'suggestedReplies',
];

/**
 * CLI profiles to read besides each CLI's default one, which is always read:
 * the renderer gathers them (settings.json's profile lists, and the library
 * teams' agents) — `importProfiles` in `apps/ui/src/renderer/settings/cli-profile-dirs.ts`.
 */
export const CLI_PROFILE_DIRS_MAX = 100;
export const CliProfileDirsSchema = z
  .array(
    z.object({
      agentKind: z.enum(AgentKind),
      dir: z.string().min(2).max(4096).startsWith('/'),
    }),
  )
  .max(CLI_PROFILE_DIRS_MAX);
export type CliProfileDirs = z.infer<typeof CliProfileDirsSchema>;

export const THEME_IDS = ['system', 'light', 'dark'] as const;

/** The most called agents one run may be told to work at once (`Settings.agentsAtOnce`). */
export const MAX_AGENTS_AT_ONCE = 64;
const agentsAtOnce = z.number().int().min(1).max(MAX_AGENTS_AT_ONCE).nullable();

/** The settings of a Mac that its chats on a machine go by. */
export const HomeAppSettingsSchema = z.object({
  agentsAtOnce,
  tools: z
    .object({ mode: GeniroToolsModeSchema, bridges: CodeModeBridgesSchema })
    .nullable()
    .default(null)
    .describe('How its agents reach Geniro’s own tools'),
  agentsMayShare: z
    .boolean()
    .default(false)
    .describe('Whether its agents may share the pages they publish'),
  pullRequestFix: PullRequestFixConfigSchema.nullable()
    .default(null)
    .describe('Its general switch of fixing pull requests'),
  suggestedReplies: SuggestedRepliesConfigSchema.nullable()
    .default(null)
    .describe(
      'Who drafts the next message of its chats, without its account folder',
    ),
});
export type HomeAppSettings = z.infer<typeof HomeAppSettingsSchema>;

export const MAX_RUN_CONFIGS = 50;
export const MAX_RUN_CONFIG_NAME = 80;
export const MAX_RUN_CONFIG_PROMPT = 4000;
export const MAX_FAST_ACTIONS = 50;
export const MAX_FAST_ACTION_NAME = 80;
export const MAX_FAST_ACTION_TEXT = 4000;
export const MAX_CONFIG_PROFILES = 20;
export const MAX_CONFIG_PROFILE_NAME = 40;
export const PROFILE_COLORS = [
  'blue',
  'purple',
  'green',
  'orange',
  'pink',
  'indigo',
  'teal',
  'red',
] as const;

const absolutePath = z
  .string()
  .min(1)
  .max(1024)
  .refine((path) => isAbsolute(path), 'must be an absolute path');
const agentKind = z.enum(AgentKind);
const branchName = z
  .string()
  .min(1)
  .max(255)
  .refine((branch) => !branch.startsWith('-'), 'must not start with a dash');
const runTarget = z.union([
  agentKind,
  z
    .string()
    .max(128)
    .regex(/^(team|agent):.+/),
  z.literal('project'),
]);
const modelParameters = z.record(
  z.string().min(1).max(64),
  z.string().min(1).max(200),
);

export const RunConfigSchema = z.strictObject({
  id: z.string().min(1).max(64),
  name: z.string().min(1).max(MAX_RUN_CONFIG_NAME),
  cwd: absolutePath,
  branch: branchName.nullable(),
  target: runTarget,
  model: z.string().min(1).max(64).nullable(),
  effort: z.string().min(1).max(64).nullable(),
  contextWindow: z.string().min(1).max(64).nullable(),
  modelParameters,
  approval: z.string().min(1).max(32).nullable(),
  configDir: absolutePath.nullable(),
  projectId: z.string().min(1).max(64).nullable().optional(),
  prompt: z.string().min(1).max(MAX_RUN_CONFIG_PROMPT).optional(),
});

export const FastActionSchema = z.strictObject({
  id: z.string().min(1).max(64),
  name: z.string().min(1).max(MAX_FAST_ACTION_NAME),
  description: z.string().min(1).max(MAX_FAST_ACTION_TEXT),
});

export const ConfigProfileSchema = z.strictObject({
  id: z.string().min(1).max(64),
  name: z.string().min(1).max(MAX_CONFIG_PROFILE_NAME),
  agent: agentKind,
  dir: absolutePath,
  color: z.enum(PROFILE_COLORS),
});

const LessonChoiceSchema = z.strictObject({
  agent: agentKind,
  configDir: absolutePath.nullable(),
  model: z.string().min(1).max(200).nullable(),
  effort: z.string().min(1).max(50).nullable(),
  contextWindow: z.string().min(1).max(50).nullable(),
  modelParameters: z.record(z.string().max(100), z.string().max(200)),
});

export const MemorySettingsSchema = z.strictObject({
  enabled: z.boolean(),
  agentWrites: z.enum(['active', 'pending']),
  nativeMemoryOff: z.boolean(),
});

export const KnowledgeSettingsSchema = z.strictObject({
  enabled: z.boolean(),
  agentWrites: z.enum(['review', 'direct', 'off']),
});

export const LessonsSettingsSchema = z.strictObject({
  mode: z.enum(['off', 'auto']),
  reflector: LessonChoiceSchema.nullable(),
  checker: LessonChoiceSchema.nullable(),
});

/** TWIN of semanticSearchSchema in apps/ui/src/main/ipc-schemas.ts. */
const SEMANTIC_SEARCH_WINDOW_MIN_DAYS = 1;
const SEMANTIC_SEARCH_WINDOW_MAX_DAYS = 3650;

export const SemanticSearchSchema = z.strictObject({
  enabled: z.boolean(),
  sources: z.strictObject({
    memory: z.boolean(),
    knowledge: z.boolean(),
    chats: z.boolean(),
  }),
  chatWindowDays: z
    .number()
    .int()
    .min(SEMANTIC_SEARCH_WINDOW_MIN_DAYS)
    .max(SEMANTIC_SEARCH_WINDOW_MAX_DAYS)
    .nullable(),
});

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

/** TWIN of `Settings.commitAttribution` in apps/ui/src/shared/contracts.ts. */
export const CommitAttributionSettingsSchema = z.strictObject({
  mode: z.enum(COMMIT_ATTRIBUTION_MODES),
  nameTemplate: commitTemplate(COMMIT_TEMPLATE_MAX_LENGTH),
  addressTemplate: commitAddressTemplate(),
  agentTrailer: z.boolean(),
});

export const AppSettingsValuesSchema = z.strictObject({
  runConfigs: z.array(RunConfigSchema).max(MAX_RUN_CONFIGS),
  fastActions: z.array(FastActionSchema).max(MAX_FAST_ACTIONS),
  configProfiles: z.array(ConfigProfileSchema).max(MAX_CONFIG_PROFILES),
  customInstructions: CustomInstructionsSchema,
  replyLanguage: z.union([z.literal(''), ReplyLanguageSchema]),
  theme: z.enum(THEME_IDS),
  commandCenterInstructions: CustomInstructionsSchema,
  memory: MemorySettingsSchema,
  knowledge: KnowledgeSettingsSchema,
  lessons: LessonsSettingsSchema,
  keptSessionIdleMinutes: z
    .number()
    .int()
    .min(MIN_KEPT_SESSION_IDLE_MINUTES)
    .max(MAX_KEPT_SESSION_IDLE_MINUTES),
  keptSessionLimit: z
    .number()
    .int()
    .min(MIN_KEPT_SESSION_LIMIT)
    .max(MAX_KEPT_SESSION_LIMIT)
    .nullable(),
  agentsAtOnce,
  semanticSearch: SemanticSearchSchema,
  commitAttribution: CommitAttributionSettingsSchema,
});

/** The body of `PUT /v1/app-settings/snapshot`, as Electron main writes it. */
export const AppSettingsSnapshotSchema = z.strictObject({
  revision: z.string().min(1).max(128),
  settings: AppSettingsValuesSchema,
});

export const AppSettingsRevisionSchema = z.strictObject({
  revision: z.string().min(1).max(128),
});

export type AppSettingsValues = z.infer<typeof AppSettingsValuesSchema>;
export type AppSettingsSnapshot = z.infer<typeof AppSettingsSnapshotSchema>;
export type LessonChoice = NonNullable<
  AppSettingsValues['lessons']['reflector']
>;
export type RunConfig = z.infer<typeof RunConfigSchema>;
export type FastAction = z.infer<typeof FastActionSchema>;
export type ConfigProfile = z.infer<typeof ConfigProfileSchema>;

/** One list's change as an agent names it: items to add, to update by id, and ids to remove. */
const listChange = <TAdd extends z.ZodType, TUpdate extends z.ZodType>(
  add: TAdd,
  update: TUpdate,
  maxItems: number,
) =>
  z
    .strictObject({
      add: z.array(add).max(maxItems).optional(),
      update: z.array(update).max(maxItems).optional(),
      remove: z.array(z.string().min(1).max(64)).max(maxItems).optional(),
    })
    .optional();

const runConfigInput = z.strictObject({
  name: z.string().min(1).max(MAX_RUN_CONFIG_NAME),
  cwd: z.string().min(1).max(1024),
  branch: z.string().min(1).max(255).nullable().optional(),
  target: z
    .string()
    .min(1)
    .max(128)
    .describe(
      "Who runs: a CLI's kind, `team:<slug>`, `agent:<handle>` for a saved agent, or `project` for whoever works in its project by default.",
    ),
  model: z.string().min(1).max(64).nullable().optional(),
  effort: z.string().min(1).max(64).nullable().optional(),
  contextWindow: z.string().min(1).max(64).nullable().optional(),
  modelParameters: modelParameters.optional(),
  approval: z.string().min(1).max(32).nullable().optional(),
  configDir: z.string().min(1).max(1024).nullable().optional(),
  projectId: z.string().min(1).max(64).nullable().optional(),
  prompt: z
    .string()
    .max(MAX_RUN_CONFIG_PROMPT)
    .optional()
    .describe(
      'The message put in the box when it is picked, never sent by itself; empty for none.',
    ),
});

const fastActionInput = z.strictObject({
  name: z.string().min(1).max(MAX_FAST_ACTION_NAME),
  description: z.string().min(1).max(MAX_FAST_ACTION_TEXT),
});

const configProfileInput = z.strictObject({
  name: z.string().min(1).max(MAX_CONFIG_PROFILE_NAME),
  agent: agentKind,
  dir: z.string().min(1).max(1024),
  color: z.enum(PROFILE_COLORS),
});

const withId = (id: string) => z.string().min(1).max(64).describe(id);

/**
 * The patch `save_settings` takes. A scalar is set as it is given; a list is
 * changed item by item (`add`, `update` by id, `remove` by id). A profile's
 * folder is the `<set:…>` token `read_settings` showed, or an absolute path for
 * a new profile.
 */
export const SettingsPatchInputSchema = z
  .strictObject({
    customInstructions: z
      .string()
      .optional()
      .describe("The user's custom instructions for every agent."),
    commandCenterInstructions: z
      .string()
      .optional()
      .describe('The standing instructions for the command center manager.'),
    replyLanguage: z
      .string()
      .max(REPLY_LANGUAGE_MAX_LENGTH)
      .optional()
      .describe('The language agents reply in; empty for none set.'),
    theme: z.enum(THEME_IDS).optional(),
    memory: z
      .strictObject({
        enabled: z.boolean().optional(),
        agentWrites: z.enum(['active', 'pending']).optional(),
        nativeMemoryOff: z.boolean().optional(),
      })
      .optional()
      .describe('The shared memory switches.'),
    knowledge: z
      .strictObject({
        enabled: z.boolean().optional(),
        agentWrites: z.enum(['review', 'direct', 'off']).optional(),
      })
      .optional()
      .describe('The knowledge store switches.'),
    lessons: z
      .strictObject({ mode: z.enum(['off', 'auto']).optional() })
      .optional()
      .describe(
        'Whether reflections run by themselves when a thread is archived.',
      ),
    keptSessionIdleMinutes: z
      .number()
      .int()
      .min(MIN_KEPT_SESSION_IDLE_MINUTES)
      .max(MAX_KEPT_SESSION_IDLE_MINUTES)
      .optional()
      .describe('How long an idle run stays warm, in minutes.'),
    keptSessionLimit: z
      .number()
      .int()
      .min(MIN_KEPT_SESSION_LIMIT)
      .max(MAX_KEPT_SESSION_LIMIT)
      .nullable()
      .optional()
      .describe(
        'How many run CLI processes are kept at once; null for the automatic limit.',
      ),
    agentsAtOnce: agentsAtOnce
      .optional()
      .describe(
        'How many called agents of one chat work at the same time, one number for every team; the rest wait their turn. null for no limit.',
      ),
    semanticSearch: z
      .strictObject({ enabled: z.boolean() })
      .optional()
      .describe(
        'Search by meaning, on or off. Turning it on downloads the search model; the app applies the switch on the Mac.',
      ),
    commitAttribution: z
      .strictObject({
        mode: z.enum(COMMIT_ATTRIBUTION_MODES).optional(),
        nameTemplate: commitTemplate(COMMIT_TEMPLATE_MAX_LENGTH).optional(),
        addressTemplate: commitAddressTemplate().optional(),
        agentTrailer: z.boolean().optional(),
      })
      .optional()
      .describe(
        "How team members mark the commits their agents make: off, as a co-author trailer (the user stays the author) or as the commit's author; the name and address templates ({name}, {team}, {agent}, {model}; {member}, {team}); whether a Geniro-Agent line names the CLI and model. A project's or a team's own choice wins over the mode.",
      ),
    runConfigs: listChange(
      runConfigInput,
      runConfigInput
        .partial()
        .extend({ id: withId('The run configuration id.') }),
      MAX_RUN_CONFIGS,
    ).describe('Saved new-chat setups.'),
    fastActions: listChange(
      fastActionInput,
      fastActionInput.partial().extend({ id: withId('The fast action id.') }),
      MAX_FAST_ACTIONS,
    ).describe('Fast actions.'),
    configProfiles: listChange(
      configProfileInput,
      configProfileInput
        .partial()
        .extend({ id: withId('The CLI profile id.') }),
      MAX_CONFIG_PROFILES,
    ).describe('Named agent configurations (CLI profiles).'),
  })
  .describe('A patch over the settings an agent may change.');

export type SettingsPatchInput = z.infer<typeof SettingsPatchInputSchema>;
