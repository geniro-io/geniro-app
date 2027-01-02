import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

import { app } from 'electron';

import {
  applySettingsDeepPatch,
  type CodeModeBridgesSettings,
  type CommitAttributionSettings,
  DEFAULT_CODE_MODE_BRIDGES,
  DEFAULT_COMMIT_ATTRIBUTION,
  DEFAULT_KNOWLEDGE,
  DEFAULT_LESSONS,
  DEFAULT_MEMORY,
  DEFAULT_NOTIFICATION_EVENTS,
  DEFAULT_PULL_REQUEST_FIXES,
  DEFAULT_RESOURCE_ALERTS,
  DEFAULT_SEMANTIC_SEARCH,
  DEFAULT_SETTINGS,
  DEFAULT_SHARING,
  DEFAULT_SUGGESTED_REPLIES,
  DEFAULT_VOICE_INPUT,
  type KnowledgeSettings,
  type LessonsSettings,
  MAX_CONFIG_PROFILES,
  MAX_FAST_ACTIONS,
  MAX_RUN_CONFIGS,
  type MemorySettings,
  type MemoryTriageConfig,
  NOTIFICATION_EVENTS,
  type NotificationEventSwitches,
  type PullRequestFixSettings,
  type PullRequestMergeMethod,
  type ResourceAlertSettings,
  type SemanticSearchSettings,
  type SemanticSearchSources,
  type Settings,
  type SettingsDeepPatch,
  type ShareDestination,
  type SharingSettings,
  type SuggestedRepliesSettings,
  type VoiceInputSettings,
} from '../shared/contracts';
import { DICTATION_WORDS_MAX } from '../shared/dictation';
import { MAX_MACHINES, MAX_UNENDED_SIGN_INS } from '../shared/machines';
import { MAX_SHARE_DESTINATIONS } from '../shared/share-destination';
import {
  autoRevokeAfterDaysSchema,
  cliKindSchema,
  codeModeBridgesSchema,
  commitAttributionSchema,
  knowledgeSchema,
  lessonChoiceSchema,
  lessonsSchema,
  memorySchema,
  notificationEventsSchema,
  pullRequestFixesSchema,
  resourceAlertsSchema,
  semanticSearchSchema,
  semanticSearchSourcesSchema,
  settingsPatchSchema,
  shareDestinationSchema,
  shareSignInSchema,
  suggestedRepliesSchema,
  voiceInputSchema,
} from './ipc-schemas';
import {
  SETTINGS_VERSION,
  storedSettingsVersion,
  withPendingMigrations,
} from './settings-migrations';

/**
 * Non-secret app settings, persisted as a plain JSON file in Electron's
 * userData dir. We hand-roll this (atomic temp+rename writes) instead of
 * pulling in electron-store, whose current major is ESM-only and breaks
 * `require` from the CommonJS main process. Secrets never live here — and there
 * are none to live anywhere: see the Secrets section of `shared/contracts.ts`
 * for why the Keychain surface was removed and why the rule still stands.
 */
function settingsPath(): string {
  return join(app.getPath('userData'), 'settings.json');
}

/**
 * The file's top-level object, or `null` when it is not one. ONE predicate for
 * both sides of the file: what the read falls back to defaults over is exactly
 * what the write preserves before replacing, so neither can come to call a
 * file readable that the other would discard.
 */
function parseSettingsObject(text: string): Record<string, unknown> | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return null;
  }
  return raw as Record<string, unknown>;
}

export function readSettings(): Settings {
  const path = settingsPath();
  const defaults = { ...DEFAULT_SETTINGS, settingsVersion: SETTINGS_VERSION };
  if (!existsSync(path)) {
    return defaults;
  }
  try {
    const stored = parseSettingsObject(readFileSync(path, 'utf8'));
    if (stored === null) {
      return defaults;
    }
    const record = withPendingMigrations(stored);
    // Salvage per key. The strict schema keeps renderer WRITES honest (ipc.ts
    // validates every patch), but the on-disk file can be newer than this
    // build — the notify-only brew flow makes version skew normal — so one
    // unknown or invalid key must cost only that key. A wholesale reset would
    // re-onboard the user, and the next updateSettings() write would make the
    // loss permanent. Merging over defaults also completes a file written by
    // an older version as the schema grows.
    const salvaged: Record<string, unknown> = {};
    for (const key of Object.keys(settingsPatchSchema.shape)) {
      if (!(key in record)) {
        continue;
      }
      if (
        key === 'cliPaths' ||
        key === 'configDirs' ||
        key === 'recentConfigDirs' ||
        key === 'agentOptions'
      ) {
        const entries = salvageCliRecord(key, record[key]);
        if (entries !== undefined) {
          salvaged[key] = entries;
        }
        continue;
      }
      if (key === 'runConfigs') {
        const configs = salvageList('runConfigs', record[key], MAX_RUN_CONFIGS);
        if (configs !== undefined) {
          salvaged[key] = configs;
        }
        continue;
      }
      if (key === 'fastActions') {
        const actions = salvageList(
          'fastActions',
          record[key],
          MAX_FAST_ACTIONS,
        );
        if (actions !== undefined) {
          salvaged[key] = actions;
        }
        continue;
      }
      if (key === 'sharing') {
        salvaged[key] = salvageSharing(record[key]);
        continue;
      }
      if (key === 'memory') {
        salvaged[key] = salvageMemory(record[key]);
        continue;
      }
      if (key === 'commitAttribution') {
        salvaged[key] = salvageCommitAttribution(record[key]);
        continue;
      }
      if (key === 'codeModeBridges') {
        salvaged[key] = salvageCodeModeBridges(record[key]);
        continue;
      }
      if (key === 'semanticSearch') {
        salvaged[key] = salvageSemanticSearch(record[key]);
        continue;
      }
      if (key === 'voiceInput') {
        salvaged[key] = salvageVoiceInput(record[key]);
        continue;
      }
      if (key === 'lessons') {
        salvaged[key] = salvageLessons(record[key]);
        continue;
      }
      if (key === 'suggestedReplies') {
        salvaged[key] = salvageSuggestedReplies(record[key]);
        continue;
      }
      if (key === 'knowledge') {
        salvaged[key] = salvageKnowledge(record[key]);
        continue;
      }
      if (key === 'resourceAlerts') {
        salvaged[key] = salvageResourceAlerts(record[key]);
        continue;
      }
      if (key === 'notificationEvents') {
        salvaged[key] = salvageNotificationEvents(record[key]);
        continue;
      }
      if (key === 'pullRequests') {
        salvaged[key] = salvagePullRequestFixes(record[key]);
        continue;
      }
      if (key === 'machines') {
        const machines = salvageList('machines', record[key], MAX_MACHINES);
        if (machines !== undefined) {
          salvaged[key] = machines;
        }
        continue;
      }
      if (key === 'unendedSignIns') {
        const records = salvageList(
          'unendedSignIns',
          record[key],
          MAX_UNENDED_SIGN_INS,
        );
        if (records !== undefined) {
          salvaged[key] = records;
        }
        continue;
      }
      if (key === 'configProfiles') {
        const profiles = salvageList(
          'configProfiles',
          record[key],
          MAX_CONFIG_PROFILES,
        );
        if (profiles !== undefined) {
          salvaged[key] = profiles;
        }
        continue;
      }
      const field = settingsPatchSchema.shape[
        key as keyof typeof settingsPatchSchema.shape
      ].safeParse(record[key]);
      if (field.success && field.data !== undefined) {
        salvaged[key] = field.data;
      }
    }
    return {
      ...DEFAULT_SETTINGS,
      ...salvaged,
      settingsVersion: storedSettingsVersion(stored),
    };
  } catch {
    return defaults;
  }
}

/**
 * The per-CLI records are nested, and zod rejects a record WHOLESALE on a
 * single unknown key or invalid value — exactly the blast radius the per-key
 * salvage exists to avoid (a newer build's extra agent kind would wipe the
 * user's still-valid binary paths). Salvage each entry by entry through the
 * same schema, so each bad entry costs only itself.
 */
function salvageCliRecord<
  K extends 'cliPaths' | 'configDirs' | 'recentConfigDirs' | 'agentOptions',
>(key: K, value: unknown): Settings[K] | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return undefined;
  }
  const salvaged: Record<string, unknown> = {};
  for (const [kind, entry] of Object.entries(
    value as Record<string, unknown>,
  )) {
    const single = settingsPatchSchema.shape[key].safeParse({ [kind]: entry });
    if (single.success && single.data) {
      Object.assign(salvaged, single.data);
    }
  }
  return salvaged;
}

/**
 * Same per-entry salvage as {@link salvageCliPaths}, for the three HAND-MANAGED
 * lists — the saved run configurations, the fast actions, and the named agent
 * configurations. Zod rejects an ARRAY wholesale on one bad element, and the
 * blast radius here is the user's whole set of them, each hand-written and
 * unrecoverable. Order is preserved: it is the order the user arranged, not an
 * MRU this file is free to re-sort.
 *
 * ONE function over all three rather than a copy each. They are different
 * features and must never be folded together in the UI — but this rule is about
 * the FILE, not the feature: entry-by-entry, unique ids, re-apply the cap. A
 * second copy is how one list would quietly acquire a fix the other lacks.
 */
function salvageList<
  K extends
    | 'runConfigs'
    | 'fastActions'
    | 'configProfiles'
    | 'machines'
    | 'unendedSignIns',
>(key: K, value: unknown, cap: number): Settings[K] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }
  const entry = settingsPatchSchema.shape[key].unwrap().element;
  const salvaged: Settings[K][number][] = [];
  const seen = new Set<string>();
  for (const candidate of value) {
    const parsed = entry.safeParse(candidate);
    if (!parsed.success) {
      continue;
    }
    // Ids must be UNIQUE, and this is the only place that can guarantee it: the
    // schema cannot express it, and every consumer keys on the id across the
    // whole list, so a duplicate in a hand-edited file makes renaming one entry
    // silently rewrite another, and deleting one remove two.
    if (seen.has(parsed.data.id)) {
      continue;
    }
    seen.add(parsed.data.id);
    salvaged.push(parsed.data);
  }
  // Salvaging entry-by-entry skips the array-level cap, so it is re-applied
  // here: an over-long hand-edited file would otherwise load in full and then
  // make every subsequent write fail its own schema.
  return salvaged.slice(0, cap) as Settings[K];
}

/**
 * The sharing settings, kept destination by destination: one destination a
 * newer build wrote, or a hand edit broke, must not cost the user every other
 * one — nor the switch beside them. Ids stay unique, and a default that names
 * a dropped destination falls back to none rather than pointing nowhere.
 */
function salvageSharing(value: unknown): SharingSettings {
  if (typeof value !== 'object' || value === null) {
    return DEFAULT_SHARING;
  }
  const record = value as Record<string, unknown>;
  const destinations: ShareDestination[] = [];
  const seen = new Set<string>();
  for (const candidate of Array.isArray(record.destinations)
    ? record.destinations
    : []) {
    const parsed = shareDestinationSchema.safeParse(
      withSalvagedSignIn(candidate),
    );
    if (!parsed.success || seen.has(parsed.data.id)) {
      continue;
    }
    seen.add(parsed.data.id);
    destinations.push(parsed.data);
  }
  const kept = destinations.slice(0, MAX_SHARE_DESTINATIONS);
  const defaultId = record.defaultDestinationId;
  return {
    destinations: kept,
    defaultDestinationId:
      typeof defaultId === 'string' && kept.some((d) => d.id === defaultId)
        ? defaultId
        : null,
    agentsMayShare: record.agentsMayShare === true,
    autoRevokeAfterDays: autoRevokeAfterDaysSchema
      .catch(null)
      .parse(record.autoRevokeAfterDays ?? null),
  };
}

/** The code-mode bridges field by field: a bad value falls back to its default. */
function salvageCodeModeBridges(value: unknown): CodeModeBridgesSettings {
  if (typeof value !== 'object' || value === null) {
    return DEFAULT_CODE_MODE_BRIDGES;
  }
  const record = value as Record<string, unknown>;
  return {
    files: codeModeBridgesSchema.shape.files
      .catch(DEFAULT_CODE_MODE_BRIDGES.files)
      .parse(record.files),
    shell: codeModeBridgesSchema.shape.shell
      .catch(DEFAULT_CODE_MODE_BRIDGES.shell)
      .parse(record.shell),
    edits: codeModeBridgesSchema.shape.edits
      .catch(DEFAULT_CODE_MODE_BRIDGES.edits)
      .parse(record.edits),
  };
}

/** Commit marking field by field: one bad value keeps the others. */
function salvageCommitAttribution(value: unknown): CommitAttributionSettings {
  if (typeof value !== 'object' || value === null) {
    return DEFAULT_COMMIT_ATTRIBUTION;
  }
  const record = value as Record<string, unknown>;
  const { shape } = commitAttributionSchema;
  return {
    mode: shape.mode.catch(DEFAULT_COMMIT_ATTRIBUTION.mode).parse(record.mode),
    nameTemplate: shape.nameTemplate
      .catch(DEFAULT_COMMIT_ATTRIBUTION.nameTemplate)
      .parse(record.nameTemplate),
    addressTemplate: shape.addressTemplate
      .catch(DEFAULT_COMMIT_ATTRIBUTION.addressTemplate)
      .parse(record.addressTemplate),
    agentTrailer: shape.agentTrailer
      .catch(DEFAULT_COMMIT_ATTRIBUTION.agentTrailer)
      .parse(record.agentTrailer),
  };
}

/** The memory settings field by field: one bad value keeps the other. */
function salvageMemory(value: unknown): MemorySettings {
  if (typeof value !== 'object' || value === null) {
    return DEFAULT_MEMORY;
  }
  const record = value as Record<string, unknown>;
  return {
    enabled: memorySchema.shape.enabled
      .catch(DEFAULT_MEMORY.enabled)
      .parse(record.enabled),
    agentWrites: memorySchema.shape.agentWrites
      .catch(DEFAULT_MEMORY.agentWrites)
      .parse(record.agentWrites),
    nativeMemoryOff: memorySchema.shape.nativeMemoryOff
      .catch(DEFAULT_MEMORY.nativeMemoryOff)
      .parse(record.nativeMemoryOff),
  };
}

/** The search settings field by field: one bad value keeps the others. */
function salvageSemanticSearch(value: unknown): SemanticSearchSettings {
  if (typeof value !== 'object' || value === null) {
    return DEFAULT_SEMANTIC_SEARCH;
  }
  const record = value as Record<string, unknown>;
  return {
    enabled: semanticSearchSchema.shape.enabled
      .catch(DEFAULT_SEMANTIC_SEARCH.enabled)
      .parse(record.enabled),
    sources: salvageSemanticSources(record.sources),
    chatWindowDays: semanticSearchSchema.shape.chatWindowDays
      .catch(DEFAULT_SEMANTIC_SEARCH.chatWindowDays)
      .parse(record.chatWindowDays),
  };
}

/** The voice input settings field by field, the words one by one: one bad value keeps the others. */
function salvageVoiceInput(value: unknown): VoiceInputSettings {
  if (typeof value !== 'object' || value === null) {
    return DEFAULT_VOICE_INPUT;
  }
  const record = value as Record<string, unknown>;
  const { shape } = voiceInputSchema;
  const words = Array.isArray(record.words) ? (record.words as unknown[]) : [];
  return {
    mode: shape.mode.catch(DEFAULT_VOICE_INPUT.mode).parse(record.mode),
    language: shape.language
      .catch(DEFAULT_VOICE_INPUT.language)
      .parse(record.language),
    microphoneId: shape.microphoneId.catch(null).parse(record.microphoneId),
    microphoneName: shape.microphoneName
      .catch(null)
      .parse(record.microphoneName),
    words: words
      .flatMap((word) => {
        const parsed = shape.words.element.safeParse(word);
        return parsed.success ? [parsed.data] : [];
      })
      .slice(0, DICTATION_WORDS_MAX),
    projectWords: shape.projectWords
      .catch(DEFAULT_VOICE_INPUT.projectWords)
      .parse(record.projectWords),
    sendAfterPause: shape.sendAfterPause
      .catch(DEFAULT_VOICE_INPUT.sendAfterPause)
      .parse(record.sendAfterPause),
  };
}

/** The sources field by field: one bad source keeps the others. */
function salvageSemanticSources(value: unknown): SemanticSearchSources {
  if (typeof value !== 'object' || value === null) {
    return DEFAULT_SEMANTIC_SEARCH.sources;
  }
  const record = value as Record<string, unknown>;
  return {
    memory: semanticSearchSourcesSchema.shape.memory
      .catch(DEFAULT_SEMANTIC_SEARCH.sources.memory)
      .parse(record.memory),
    knowledge: semanticSearchSourcesSchema.shape.knowledge
      .catch(DEFAULT_SEMANTIC_SEARCH.sources.knowledge)
      .parse(record.knowledge),
    chats: semanticSearchSourcesSchema.shape.chats
      .catch(DEFAULT_SEMANTIC_SEARCH.sources.chats)
      .parse(record.chats),
  };
}

/**
 * The lessons settings field by field: one bad value keeps the others. The
 * dev stand's `offer` mode reads as `auto`, and its agent, model and effort
 * become the reflector's choice.
 */
function salvageLessons(value: unknown): LessonsSettings {
  if (typeof value !== 'object' || value === null) {
    return DEFAULT_LESSONS;
  }
  const record = value as Record<string, unknown>;
  return {
    mode: lessonsSchema.shape.mode
      .catch(DEFAULT_LESSONS.mode)
      .parse(record.mode === 'offer' ? 'auto' : record.mode),
    reflector: salvageLessonChoice(
      record.reflector === undefined
        ? legacyReflectorOf(record)
        : record.reflector,
    ),
    checker: salvageLessonChoice(record.checker),
  };
}

function legacyReflectorOf(record: Record<string, unknown>): unknown {
  if (typeof record.agentKind !== 'string') {
    return null;
  }
  return {
    agent: record.agentKind,
    configDir: null,
    model: record.model ?? null,
    effort: record.effort ?? null,
    contextWindow: null,
    modelParameters: {},
  };
}

/** One lessons choice field by field: a choice with no valid agent is no choice. */
function salvageLessonChoice(value: unknown): MemoryTriageConfig | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }
  const record = value as Record<string, unknown>;
  const agent = cliKindSchema.safeParse(record.agent);
  if (!agent.success) {
    return null;
  }
  const shape = lessonChoiceSchema.shape;
  return {
    agent: agent.data,
    configDir: shape.configDir.catch(null).parse(record.configDir ?? null),
    model: shape.model.catch(null).parse(record.model ?? null),
    effort: shape.effort.catch(null).parse(record.effort ?? null),
    contextWindow: shape.contextWindow
      .catch(null)
      .parse(record.contextWindow ?? null),
    modelParameters: shape.modelParameters
      .catch({})
      .parse(record.modelParameters ?? {}),
  };
}

/** The suggested replies settings field by field: one bad value keeps the others. */
function salvageSuggestedReplies(value: unknown): SuggestedRepliesSettings {
  if (typeof value !== 'object' || value === null) {
    return DEFAULT_SUGGESTED_REPLIES;
  }
  const record = value as Record<string, unknown>;
  const { enabled, writer, chosen } = suggestedRepliesSchema.shape;
  return {
    enabled: enabled
      .catch(DEFAULT_SUGGESTED_REPLIES.enabled)
      .parse(record.enabled),
    writer: writer.catch(DEFAULT_SUGGESTED_REPLIES.writer).parse(record.writer),
    chosen: chosen.catch(DEFAULT_SUGGESTED_REPLIES.chosen).parse(record.chosen),
  };
}

/** The knowledge settings field by field: one bad value keeps the other. */
function salvageKnowledge(value: unknown): KnowledgeSettings {
  if (typeof value !== 'object' || value === null) {
    return DEFAULT_KNOWLEDGE;
  }
  const record = value as Record<string, unknown>;
  return {
    enabled: knowledgeSchema.shape.enabled
      .catch(DEFAULT_KNOWLEDGE.enabled)
      .parse(record.enabled),
    agentWrites: knowledgeSchema.shape.agentWrites
      .catch(DEFAULT_KNOWLEDGE.agentWrites)
      .parse(record.agentWrites),
  };
}

/** The notification switches one by one: one bad value keeps the rest. */
function salvageNotificationEvents(value: unknown): NotificationEventSwitches {
  const record =
    typeof value === 'object' && value !== null
      ? (value as Record<string, unknown>)
      : {};
  return Object.fromEntries(
    NOTIFICATION_EVENTS.map((event) => [
      event,
      notificationEventsSchema.shape[event]
        .catch(DEFAULT_NOTIFICATION_EVENTS[event])
        .parse(record[event]),
    ]),
  ) as NotificationEventSwitches;
}

/** The resource watch settings field by field: one bad value keeps the rest. */
function salvageResourceAlerts(value: unknown): ResourceAlertSettings {
  if (typeof value !== 'object' || value === null) {
    return DEFAULT_RESOURCE_ALERTS;
  }
  const record = value as Record<string, unknown>;
  const shape = resourceAlertsSchema.shape;
  return {
    enabled: shape.enabled
      .catch(DEFAULT_RESOURCE_ALERTS.enabled)
      .parse(record.enabled),
    threadMemoryBytes: shape.threadMemoryBytes
      .catch(DEFAULT_RESOURCE_ALERTS.threadMemoryBytes)
      .parse(record.threadMemoryBytes),
    growthBytesPerMinute: shape.growthBytesPerMinute
      .catch(DEFAULT_RESOURCE_ALERTS.growthBytesPerMinute)
      .parse(record.growthBytesPerMinute),
    minFreeDiskBytes: shape.minFreeDiskBytes
      .catch(DEFAULT_RESOURCE_ALERTS.minFreeDiskBytes)
      .parse(record.minFreeDiskBytes),
  };
}

function salvagePullRequestFixes(value: unknown): PullRequestFixSettings {
  if (typeof value !== 'object' || value === null) {
    return DEFAULT_PULL_REQUEST_FIXES;
  }
  const record = value as Record<string, unknown>;
  const shape = pullRequestFixesSchema.shape;
  return {
    autoFix: shape.autoFix
      .catch(DEFAULT_PULL_REQUEST_FIXES.autoFix)
      .parse(record.autoFix),
    offSince: shape.offSince.catch(null).parse(record.offSince),
    followSince: shape.followSince.catch(null).parse(record.followSince),
    mergeMethods: shape.mergeMethods.catch({}).parse(record.mergeMethods),
  };
}

/**
 * A destination with its optional `signIn` cut down to the fields that still
 * parse, so a broken login command or pattern list costs only that field —
 * never the destination agents share to.
 */
function withSalvagedSignIn(candidate: unknown): unknown {
  if (
    typeof candidate !== 'object' ||
    candidate === null ||
    !('signIn' in candidate)
  ) {
    return candidate;
  }
  const { signIn, ...rest } = candidate as Record<string, unknown>;
  if (typeof signIn !== 'object' || signIn === null) {
    return rest;
  }
  const fields = signIn as Record<string, unknown>;
  const kept: Record<string, unknown> = {};
  for (const field of ['login', 'patterns'] as const) {
    if (
      fields[field] !== undefined &&
      shareSignInSchema.safeParse({ [field]: fields[field] }).success
    ) {
      kept[field] = fields[field];
    }
  }
  return Object.keys(kept).length === 0 ? rest : { ...rest, signIn: kept };
}

/**
 * Copies a settings.json that does not parse as an object to
 * `settings.json.corrupt-<timestamp>` beside it, before a write replaces it.
 *
 * The read answers such a file with DEFAULTS, so the first write after it —
 * `{...readSettings(), ...patch}` — is defaults plus one field, renamed over
 * the only copy of the user's run configurations, fast actions, named
 * profiles and custom instructions. Those are hand-written and nothing else
 * holds them. A file this build cannot parse may still be one a person (or a
 * newer build) can, so its bytes are kept verbatim.
 *
 * Here rather than at the read, because reads are frequent and a backup per
 * read would pile up; the write is the moment the loss would become
 * permanent, and after it the file parses, so this fires once per corruption.
 * A parseable file is never copied. One that cannot even be READ throws, and
 * the write with it: replacing bytes nobody could look at is the loss this
 * exists to prevent.
 */
function preserveUnparseableSettings(path: string): void {
  let bytes: Buffer;
  try {
    bytes = readFileSync(path);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
      return;
    }
    throw err;
  }
  if (parseSettingsObject(bytes.toString('utf8')) !== null) {
    return;
  }
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  // 0600 at CREATION (and `wx`, never over an existing file), as the device
  // registry writes: this may be the user's only copy of what it holds.
  writeFileSync(`${path}.corrupt-${stamp}`, bytes, {
    mode: 0o600,
    flag: 'wx',
  });
}

type SettingsListener = (settings: Settings) => void;
const settingsListeners = new Set<SettingsListener>();

/**
 * Told after every write that reached the file — the one seam every write
 * passes through, so a listener cannot miss a writer added later. A listener
 * must not throw: the write has already happened.
 */
export function onSettingsWritten(listener: SettingsListener): () => void {
  settingsListeners.add(listener);
  return () => settingsListeners.delete(listener);
}

/**
 * What a write puts in a file still below {@link SETTINGS_VERSION}: the raw file
 * with only the keys this write changes replaced. A migration that failed at
 * launch is tried again at the next one, and it needs every value it reshapes
 * or carries over still in its old form, not the salvaged default.
 */
function unmigratedFile(
  path: string,
  next: Settings,
  written: ReadonlySet<string>,
): Record<string, unknown> | null {
  let record: Record<string, unknown> | null;
  try {
    record = parseSettingsObject(readFileSync(path, 'utf8'));
  } catch {
    return null;
  }
  if (record === null || storedSettingsVersion(record) >= SETTINGS_VERSION) {
    return null;
  }
  const current: Record<string, unknown> = { ...readSettings() };
  const changed = Object.entries(next).filter(
    ([key, value]) =>
      written.has(key) || !isDeepStrictEqual(value, current[key]),
  );
  return { ...record, ...Object.fromEntries(changed) };
}

/** `written`: the keys the caller set on purpose, kept even where they equal what was read. */
export function writeSettings(
  next: Settings,
  written: ReadonlySet<string> = new Set(),
): Settings {
  const path = settingsPath();
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.tmp`;
  writeFileSync(
    tmp,
    JSON.stringify(unmigratedFile(path, next, written) ?? next, null, 2),
    'utf8',
  );
  preserveUnparseableSettings(path);
  renameSync(tmp, path);
  for (const listener of settingsListeners) {
    listener(next);
  }
  return next;
}

/**
 * Everything but the switch is main's: a patch from a window or a paired phone
 * moves only that, and switching it off is dated here.
 */
function withFixStamps(current: Settings, next: Settings): Settings {
  const { autoFix: wasOn, offSince, ...mains } = current.pullRequests;
  const { autoFix } = next.pullRequests;
  return {
    ...next,
    pullRequests: {
      autoFix,
      offSince: wasOn && !autoFix ? new Date().toISOString() : offSince,
      ...mains,
    },
  };
}

export function stampFollowSince(): void {
  const current = readSettings();
  if (current.pullRequests.followSince !== null) {
    return;
  }
  writeSettings(
    {
      ...current,
      pullRequests: {
        ...current.pullRequests,
        followSince: new Date().toISOString(),
      },
    },
    new Set(['pullRequests']),
  );
}

/** Repositories whose last way of merging is kept; the one used longest ago goes first. */
const MAX_MERGE_METHODS = 200;

export function rememberMergeMethod(
  repository: string,
  method: PullRequestMergeMethod,
): void {
  const current = readSettings();
  const { [repository]: _, ...others } = current.pullRequests.mergeMethods;
  writeSettings(
    {
      ...current,
      pullRequests: {
        ...current.pullRequests,
        mergeMethods: Object.fromEntries([
          ...Object.entries(others).slice(1 - MAX_MERGE_METHODS),
          [repository, method],
        ]),
      },
    },
    new Set(['pullRequests']),
  );
}

export function updateSettings(patch: Partial<Settings>): Settings {
  const current = readSettings();
  return writeSettings(
    withFixStamps(current, { ...current, ...patch }),
    new Set(Object.keys(patch)),
  );
}

/**
 * {@link updateSettings} that merges each nested setting object one level deep,
 * so a patch of one field keeps the object's other fields. The read, the merge
 * and the write run in one synchronous block, so no other write lands between
 * them.
 */
export function patchSettings(patch: SettingsDeepPatch): Settings {
  const current = readSettings();
  return writeSettings(
    withFixStamps(current, applySettingsDeepPatch(current, patch)),
    new Set(Object.keys(patch)),
  );
}

/** What {@link updateSettingsIfHeld} answers. */
export type SettingsApplyResult =
  { ok: true; settings: Settings } | { ok: false; reason: 'changed' };

/** Whether every key `patch` names still holds the value `expected` gives it. */
export function settingsHeld(
  patch: Partial<Settings>,
  expected: Partial<Settings>,
): boolean {
  const current = readSettings();
  return (Object.keys(patch) as (keyof Settings)[]).every(
    (key) => key in expected && isDeepStrictEqual(current[key], expected[key]),
  );
}

/**
 * Writes `patch` only while every key it names still holds the value `expected`
 * gives it. The check and the write run in one synchronous block, so no other
 * write lands between them.
 */
export function updateSettingsIfHeld(
  patch: Partial<Settings>,
  expected: Partial<Settings>,
): SettingsApplyResult {
  if (!settingsHeld(patch, expected)) {
    return { ok: false, reason: 'changed' };
  }
  const current = readSettings();
  const keys = Object.keys(patch) as (keyof Settings)[];
  return {
    ok: true,
    settings: writeSettings(
      withFixStamps(current, { ...current, ...patch }),
      new Set(keys),
    ),
  };
}
