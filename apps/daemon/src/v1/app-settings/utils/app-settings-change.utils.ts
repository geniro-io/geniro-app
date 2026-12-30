import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';

import {
  RESOURCE_CARD_UNSET,
  type ResourceCardChange,
  type ResourceCardInput,
  type ResourceCardVocabulary,
} from '../../agents/chat.types';
import { isUnattendedApproval } from '../../teams/utils/unattended';
import {
  APP_SETTINGS_FIELDS,
  type AppSettingsField,
  type AppSettingsValues,
  AppSettingsValuesSchema,
  type ConfigProfile,
  REMOTE_REFUSED_SETTINGS_KEYS,
  type RunConfig,
  type SettingsPatchInput,
} from '../app-settings.types';
import { isConfigDirToken } from './app-settings-tokens';

/** A refusal the card is never raised for: its code and the words the agent reads. */
export interface PlanRefusal {
  ok: false;
  code: string;
  message: string;
}

export interface PlannedChange {
  ok: true;
  /** Every field of the settings after the change. */
  values: AppSettingsValues;
  /** The fields that change, in the order of `APP_SETTINGS_FIELDS`. */
  changed: AppSettingsField[];
  /** Project names by id, for the rows that name a run configuration's project. */
  projects: ReadonlyMap<string, string>;
}

type Draft = Record<string, unknown>;
type ListChange = {
  add?: Record<string, unknown>[];
  update?: (Record<string, unknown> & { id: string })[];
  remove?: string[];
};
/** One line of a row: a label and the value written out in full. */
type Field = [label: string, value: string];

const LABELS: Record<AppSettingsField, string> = {
  runConfigs: 'Saved setups',
  fastActions: 'Saved prompts',
  configProfiles: 'Accounts',
  customInstructions: 'Custom instructions',
  replyLanguage: 'Reply language',
  theme: 'Theme',
  commandCenterInstructions: 'Manager instructions',
  memory: 'Memory',
  knowledge: 'Knowledge',
  lessons: 'Lessons',
  semanticSearch: 'Search by meaning',
  keptSessionIdleMinutes: 'Kept sessions, idle minutes',
  keptSessionLimit: 'Kept sessions, limit',
  agentsAtOnce: 'Agents at the same time',
  commitAttribution: 'Commit marking',
};

/** The change `patch` would make to `current`, or the refusal that keeps the card from being raised. */
export function planSettingsChange(
  current: AppSettingsValues,
  patch: SettingsPatchInput,
  dirs: ReadonlyMap<string, string>,
  projects: ReadonlyMap<string, string> = new Map(),
): PlannedChange | PlanRefusal {
  const resolved = resolveConfigDirs(patch, dirs);
  if (resolved === null) {
    return {
      ok: false,
      code: 'CONFIG_DIR_UNKNOWN',
      message:
        'a profile folder token names no profile of the settings the app sent; call read_settings and use its token as it shows it',
    };
  }
  const draft: Draft = {};
  if (resolved.customInstructions !== undefined) {
    draft.customInstructions = resolved.customInstructions;
  }
  if (resolved.commandCenterInstructions !== undefined) {
    draft.commandCenterInstructions = resolved.commandCenterInstructions;
  }
  if (resolved.replyLanguage !== undefined) {
    draft.replyLanguage = resolved.replyLanguage;
  }
  if (resolved.theme !== undefined) {
    draft.theme = resolved.theme;
  }
  if (resolved.keptSessionIdleMinutes !== undefined) {
    draft.keptSessionIdleMinutes = resolved.keptSessionIdleMinutes;
  }
  if (resolved.keptSessionLimit !== undefined) {
    draft.keptSessionLimit = resolved.keptSessionLimit;
  }
  if (resolved.agentsAtOnce !== undefined) {
    draft.agentsAtOnce = resolved.agentsAtOnce;
  }
  if (resolved.memory !== undefined) {
    draft.memory = { ...current.memory, ...resolved.memory };
  }
  if (resolved.knowledge !== undefined) {
    draft.knowledge = { ...current.knowledge, ...resolved.knowledge };
  }
  if (resolved.lessons !== undefined) {
    draft.lessons = { ...current.lessons, ...resolved.lessons };
  }
  if (resolved.commitAttribution !== undefined) {
    draft.commitAttribution = {
      ...current.commitAttribution,
      ...resolved.commitAttribution,
    };
  }
  if (resolved.semanticSearch !== undefined) {
    draft.semanticSearch = {
      ...current.semanticSearch,
      enabled: resolved.semanticSearch.enabled,
    };
  }
  for (const [field, change, fallback, defaults] of [
    [
      'runConfigs',
      resolved.runConfigs,
      current.runConfigs,
      RUN_CONFIG_DEFAULTS,
    ],
    ['fastActions', resolved.fastActions, current.fastActions, {}],
    ['configProfiles', resolved.configProfiles, current.configProfiles, {}],
  ] as const) {
    if (change === undefined) {
      continue;
    }
    const applied = applyList(fallback, change, defaults);
    if (!applied.ok) {
      return {
        ok: false,
        code: 'UNKNOWN_ITEM',
        message: `${field}: ${applied.message}`,
      };
    }
    draft[field] = applied.items;
  }

  const merged = AppSettingsValuesSchema.safeParse({ ...current, ...draft });
  if (!merged.success) {
    const issue = merged.error.issues[0];
    return {
      ok: false,
      code: 'INVALID_SETTINGS',
      message: issue
        ? `${issue.path.join('.') || 'settings'}: ${issue.message}`
        : 'the settings would not parse',
    };
  }
  const changed = APP_SETTINGS_FIELDS.filter(
    (field) => !isDeepStrictEqual(merged.data[field], current[field]),
  );
  if (changed.length === 0) {
    return {
      ok: false,
      code: 'NOTHING_CHANGED',
      message: 'the settings already hold these values; nothing to change',
    };
  }
  return { ok: true, values: merged.data, changed, projects };
}

/** The card for a planned change: what it shows, and the plan its Apply's write carries. */
export function settingsCardOf(
  revision: string,
  current: AppSettingsValues,
  planned: PlannedChange,
): { input: ResourceCardInput; plan: Record<string, unknown> } {
  const patch = Object.fromEntries(
    planned.changed.map((field) => [field, planned.values[field]]),
  );
  const expected = Object.fromEntries(
    planned.changed.map((field) => [field, current[field]]),
  );
  const macOnly = planned.changed.filter((field) =>
    REMOTE_REFUSED_SETTINGS_KEYS.includes(field),
  );
  const notices = changeNotices(current, planned.values);
  return {
    input: {
      resource: 'settings',
      action: 'change',
      name: 'Settings',
      summary: `Change settings: ${planned.changed.map((field) => LABELS[field]).join(', ')}`,
      primary: 'Apply',
      changes: planned.changed.flatMap((field) =>
        changeRowsOf(field, current, planned.values, planned.projects),
      ),
      ...(notices.length === 0 ? {} : { notices }),
      settings: { patch, expected, macOnly },
    },
    plan: { revision, patch, expected },
  };
}

function resolveConfigDirs(
  patch: SettingsPatchInput,
  dirs: ReadonlyMap<string, string>,
): SettingsPatchInput | null {
  let unknown = false;
  const resolve = (value: string): string => {
    if (!isConfigDirToken(value)) {
      return value;
    }
    const path = dirs.get(value);
    if (path === undefined) {
      unknown = true;
      return value;
    }
    return path;
  };
  const resolveItems = <T extends Record<string, unknown>>(
    items: T[] | undefined,
    key: 'configDir' | 'dir',
  ): T[] | undefined =>
    items?.map((item) => {
      const value = item[key];
      return typeof value === 'string'
        ? { ...item, [key]: resolve(value) }
        : item;
    });
  const runConfigs = patch.runConfigs && {
    ...patch.runConfigs,
    add: resolveItems(patch.runConfigs.add, 'configDir'),
    update: resolveItems(patch.runConfigs.update, 'configDir'),
  };
  const configProfiles = patch.configProfiles && {
    ...patch.configProfiles,
    add: resolveItems(patch.configProfiles.add, 'dir'),
    update: resolveItems(patch.configProfiles.update, 'dir'),
  };
  if (unknown) {
    return null;
  }
  return { ...patch, runConfigs, configProfiles };
}

/** What a new run configuration holds where the agent names nothing. */
const RUN_CONFIG_DEFAULTS = {
  branch: null,
  model: null,
  effort: null,
  contextWindow: null,
  modelParameters: {},
  approval: null,
  configDir: null,
  projectId: null,
};

function applyList(
  items: readonly Record<string, unknown>[],
  change: ListChange,
  defaults: Record<string, unknown>,
):
  | { ok: true; items: Record<string, unknown>[] }
  | { ok: false; message: string } {
  let list = [...items];
  for (const update of change.update ?? []) {
    const index = list.findIndex((item) => item.id === update.id);
    const existing = list[index];
    if (existing === undefined) {
      return { ok: false, message: `no item ${update.id} to update` };
    }
    list[index] = withoutEmptyPrompt({ ...existing, ...update });
  }
  for (const id of change.remove ?? []) {
    if (!list.some((item) => item.id === id)) {
      return { ok: false, message: `no item ${id} to remove` };
    }
    list = list.filter((item) => item.id !== id);
  }
  for (const input of change.add ?? []) {
    list.push(withoutEmptyPrompt({ ...defaults, id: randomUUID(), ...input }));
  }
  return { ok: true, items: list };
}

function withoutEmptyPrompt(
  item: Record<string, unknown>,
): Record<string, unknown> {
  const { prompt, ...rest } = item;
  return prompt === '' ? rest : item;
}

function changeNotices(
  current: AppSettingsValues,
  values: AppSettingsValues,
): string[] {
  const notices: string[] = [];
  if (values.lessons.mode === 'auto' && current.lessons.mode !== 'auto') {
    notices.push(
      'Reflections run by themselves when a thread is archived, and each one spends agent time.',
    );
  }
  if (
    values.commitAttribution.mode === 'author' &&
    current.commitAttribution.mode !== 'author'
  ) {
    notices.push(
      "New team runs make the member each commit's author: repositories that check DCO sign-offs, CLAs or authors may refuse those commits.",
    );
  }
  if (values.semanticSearch.enabled && !current.semanticSearch.enabled) {
    notices.push(
      'Search by meaning downloads its search model on this Mac when it is switched on.',
    );
  }
  for (const config of values.runConfigs) {
    const before = current.runConfigs.find((item) => item.id === config.id);
    if (
      isUnattendedApproval(config.approval) &&
      !isUnattendedApproval(before?.approval)
    ) {
      notices.push(`${config.name} runs without asking`);
    }
    const profileMoved =
      before === undefined
        ? config.configDir !== null
        : before.configDir !== config.configDir;
    if (profileMoved) {
      notices.push(`${config.name} runs under another account`);
    }
  }
  return notices;
}

function changeRowsOf(
  field: AppSettingsField,
  current: AppSettingsValues,
  values: AppSettingsValues,
  projects: ReadonlyMap<string, string>,
): ResourceCardChange[] {
  switch (field) {
    case 'runConfigs':
      return itemRows(
        'Saved setup',
        current.runConfigs,
        values.runConfigs,
        (config, profiles) => runConfigFields(config, profiles, projects),
        current.configProfiles,
        values.configProfiles,
        { lineVocabulary: { Approval: 'approval' } },
        runConfigModelAgent,
      );
    case 'fastActions':
      return itemRows(
        'Saved prompt',
        current.fastActions,
        values.fastActions,
        (action) => [
          ['Name', action.name],
          ['Description', action.description],
        ],
        [],
        [],
      );
    case 'configProfiles':
      return profileRows(current, values);
    case 'customInstructions':
      return [
        textRow(
          LABELS.customInstructions,
          textOf(current.customInstructions),
          textOf(values.customInstructions),
        ),
      ];
    case 'commandCenterInstructions':
      return [
        textRow(
          LABELS.commandCenterInstructions,
          textOf(current.commandCenterInstructions),
          textOf(values.commandCenterInstructions),
        ),
      ];
    case 'replyLanguage':
      return [
        textRow(
          LABELS.replyLanguage,
          textOf(current.replyLanguage),
          textOf(values.replyLanguage),
        ),
      ];
    case 'theme':
      return [
        textRow(LABELS.theme, current.theme, values.theme, {
          vocabulary: 'theme',
        }),
      ];
    case 'memory':
      return [
        ...flagRow('Memory', current.memory.enabled, values.memory.enabled),
        ...flagRow(
          'Memory writes',
          current.memory.agentWrites,
          values.memory.agentWrites,
          'memoryWrites',
        ),
        ...flagRow(
          'Native memory off',
          current.memory.nativeMemoryOff,
          values.memory.nativeMemoryOff,
        ),
      ];
    case 'knowledge':
      return [
        ...flagRow(
          'Knowledge',
          current.knowledge.enabled,
          values.knowledge.enabled,
        ),
        ...flagRow(
          'Knowledge writes',
          current.knowledge.agentWrites,
          values.knowledge.agentWrites,
          'knowledgeWrites',
        ),
      ];
    case 'lessons':
      return flagRow(
        'Lessons',
        current.lessons.mode,
        values.lessons.mode,
        'lessonsMode',
      );
    case 'semanticSearch':
      return [
        textRow(
          LABELS.semanticSearch,
          onOff(current.semanticSearch.enabled),
          onOff(values.semanticSearch.enabled),
        ),
      ];
    case 'commitAttribution':
      return [
        ...flagRow(
          'Commit marking',
          current.commitAttribution.mode,
          values.commitAttribution.mode,
          'commitAttribution',
        ),
        ...flagRow(
          'Commit name',
          current.commitAttribution.nameTemplate,
          values.commitAttribution.nameTemplate,
        ),
        ...flagRow(
          'Commit address',
          current.commitAttribution.addressTemplate,
          values.commitAttribution.addressTemplate,
        ),
        ...flagRow(
          'Agent app and model line in commits',
          current.commitAttribution.agentTrailer,
          values.commitAttribution.agentTrailer,
        ),
      ];
    case 'keptSessionIdleMinutes':
      return [
        textRow(
          LABELS.keptSessionIdleMinutes,
          `${current.keptSessionIdleMinutes} min`,
          `${values.keptSessionIdleMinutes} min`,
        ),
      ];
    case 'keptSessionLimit':
      return [
        textRow(
          LABELS.keptSessionLimit,
          current.keptSessionLimit === null
            ? 'automatic'
            : String(current.keptSessionLimit),
          values.keptSessionLimit === null
            ? 'automatic'
            : String(values.keptSessionLimit),
        ),
      ];
    case 'agentsAtOnce':
      return [
        textRow(
          LABELS.agentsAtOnce,
          String(current.agentsAtOnce ?? 'no limit'),
          String(values.agentsAtOnce ?? 'no limit'),
        ),
      ];
  }
}

/**
 * One row per item: added (every field written out), removed (its name), or
 * changed (only the fields that differ, before and after).
 */
function itemRows<T extends { id: string; name: string }>(
  kind: string,
  before: readonly T[],
  after: readonly T[],
  fieldsOf: (item: T, profiles: readonly ConfigProfile[]) => Field[],
  profilesBefore: readonly ConfigProfile[],
  profilesAfter: readonly ConfigProfile[],
  mark: ValueMark = {},
  modelAgentOf: (item: T) => string | null = () => null,
): ResourceCardChange[] {
  const rows: ResourceCardChange[] = [];
  const withModels = (
    was: T | null,
    now: T | null,
    row: ResourceCardChange,
  ): ResourceCardChange => {
    const modelAgents = {
      was: was === null ? null : modelAgentOf(was),
      becomes: now === null ? null : modelAgentOf(now),
    };
    return modelAgents.was === null && modelAgents.becomes === null
      ? row
      : { ...row, modelAgents: { ...modelAgents, line: 'Model' } };
  };
  const previous = new Map(before.map((item) => [item.id, item]));
  const kept = new Set(after.map((item) => item.id));
  for (const item of after) {
    const label = `${kind}: ${item.name}`;
    const was = previous.get(item.id);
    if (was === undefined) {
      rows.push(
        withModels(
          null,
          item,
          textRow(label, null, linesOf(fieldsOf(item, profilesAfter)), mark),
        ),
      );
      continue;
    }
    const differing = differingFields(
      fieldsOf(was, profilesBefore),
      fieldsOf(item, profilesAfter),
    );
    if (differing.length > 0) {
      rows.push(
        withModels(
          was,
          item,
          textRow(
            label,
            linesOf(differing.map(([old]) => old)),
            linesOf(differing.map(([, now]) => now)),
            mark,
          ),
        ),
      );
    }
  }
  for (const item of before) {
    if (!kept.has(item.id)) {
      rows.push(textRow(`${kind}: ${item.name}`, item.name, null));
    }
  }
  return rows;
}

function profileRows(
  current: AppSettingsValues,
  values: AppSettingsValues,
): ResourceCardChange[] {
  const rows: ResourceCardChange[] = [];
  const previous = new Map(
    current.configProfiles.map((profile) => [profile.id, profile]),
  );
  const kept = new Set(values.configProfiles.map((profile) => profile.id));
  const shown = (profile: ConfigProfile): Field[] => [
    ['Name', profile.name],
    ['Agent', profile.agent],
    ['Colour', profile.color],
  ];
  for (const profile of values.configProfiles) {
    const label = `Account: ${profile.name}`;
    const was = previous.get(profile.id);
    if (was === undefined) {
      rows.push(
        textRow(
          label,
          null,
          linesOf([...shown(profile), ['Folder', profile.dir]]),
        ),
      );
      continue;
    }
    const differing = differingFields(shown(was), shown(profile));
    const wasLines = differing.map(([old]) => old);
    const nowLines = differing.map(([, next]) => next);
    if (was.dir !== profile.dir) {
      wasLines.push(['Folder', was.dir]);
      nowLines.push(['Folder', profile.dir]);
    }
    if (wasLines.length > 0) {
      rows.push(textRow(label, linesOf(wasLines), linesOf(nowLines)));
    }
  }
  for (const profile of current.configProfiles) {
    if (!kept.has(profile.id)) {
      rows.push(textRow(`Account: ${profile.name}`, profile.name, null));
    }
  }
  return rows;
}

/** The CLI whose model list names a run configuration's model; null where the runner brings its own, or no model is set. */
function runConfigModelAgent(config: RunConfig): string | null {
  return config.model === null || !isCliTarget(config.target)
    ? null
    : config.target;
}

function isCliTarget(target: string): boolean {
  return target !== 'project' && !target.includes(':');
}

function runConfigFields(
  config: RunConfig,
  profiles: readonly ConfigProfile[],
  projects: ReadonlyMap<string, string>,
): Field[] {
  const project = config.projectId ?? null;
  return [
    ['Name', config.name],
    [
      'Agent or team',
      config.target === 'project'
        ? 'whoever works in the project'
        : config.target,
    ],
    ['Folder', config.cwd],
    ['Branch', config.branch ?? RESOURCE_CARD_UNSET],
    ['Model', config.model ?? 'default'],
    ['Effort', config.effort ?? 'default'],
    ['Context window', config.contextWindow ?? 'default'],
    ['Model settings', settingsLine(config.modelParameters)],
    ['Approval', config.approval ?? 'default'],
    [
      'Account',
      config.configDir === null
        ? 'default'
        : profileNameOf(config.configDir, profiles),
    ],
    [
      'Project',
      project === null
        ? RESOURCE_CARD_UNSET
        : (projects.get(project) ?? 'a project that no longer exists'),
    ],
    ['Message', config.prompt ?? RESOURCE_CARD_UNSET],
  ];
}

/**
 * What the card shows for a run configuration's profile folder: the profile's
 * name, with its folder when another profile shares that name, and the folder
 * itself when no profile names it. The card is read by the user, never the agent.
 */
function profileNameOf(
  dir: string,
  profiles: readonly ConfigProfile[],
): string {
  const named = profiles.find((profile) => profile.dir === dir);
  if (named === undefined) {
    return dir;
  }
  const shared =
    profiles.filter((profile) => profile.name === named.name).length > 1;
  return shared ? `${named.name} (${dir})` : named.name;
}

function settingsLine(parameters: Record<string, string>): string {
  const entries = Object.entries(parameters);
  return entries.length === 0
    ? 'default'
    : entries.map(([key, value]) => `${key}: ${value}`).join('; ');
}

function differingFields(before: Field[], after: Field[]): [Field, Field][] {
  return after
    .map((field, index): [Field, Field] => [before[index] ?? field, field])
    .filter(([old, now]) => old[1] !== now[1]);
}

function linesOf(fields: Field[]): string {
  return fields.map(([label, value]) => `${label}: ${value}`).join('\n');
}

type ValueMark = Pick<ResourceCardChange, 'vocabulary' | 'lineVocabulary'>;

function textRow(
  label: string,
  was: string | null,
  becomes: string | null,
  mark: ValueMark = {},
): ResourceCardChange {
  return {
    label,
    was,
    becomes,
    tag: was === null ? 'added' : becomes === null ? 'removed' : 'changed',
    ...mark,
  };
}

function flagRow(
  label: string,
  before: boolean | string,
  after: boolean | string,
  vocabulary?: ResourceCardVocabulary,
): ResourceCardChange[] {
  if (before === after) {
    return [];
  }
  const word = (value: boolean | string): string =>
    typeof value === 'boolean' ? onOff(value) : value;
  return [
    textRow(
      label,
      word(before),
      word(after),
      vocabulary === undefined ? {} : { vocabulary },
    ),
  ];
}

/** The whole text, as it is: the renderer folds it, the card never cuts it. */
function textOf(text: string): string | null {
  return text === '' ? null : text;
}

function onOff(on: boolean): string {
  return on ? 'on' : 'off';
}
