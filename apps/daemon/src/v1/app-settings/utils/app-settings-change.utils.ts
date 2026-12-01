import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';

import type {
  ResourceCardChange,
  ResourceCardInput,
} from '../../agents/chat.types';
import {
  APP_SETTINGS_FIELDS,
  type AppSettingsField,
  type AppSettingsValues,
  AppSettingsValuesSchema,
  REMOTE_REFUSED_SETTINGS_KEYS,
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
}

type Draft = Record<string, unknown>;
type ListChange = {
  add?: Record<string, unknown>[];
  update?: (Record<string, unknown> & { id: string })[];
  remove?: string[];
};

const LABELS: Record<AppSettingsField, string> = {
  semanticSearch: 'Search by meaning',
  runConfigs: 'Run configurations',
  fastActions: 'Fast actions',
  configProfiles: 'CLI profiles',
  customInstructions: 'Custom instructions',
  replyLanguage: 'Reply language',
  theme: 'Theme',
  commandCenterInstructions: 'Command center instructions',
  memory: 'Memory',
  knowledge: 'Knowledge',
  lessons: 'Lessons',
  keptSessionIdleMinutes: 'Kept sessions, idle minutes',
  keptSessionLimit: 'Kept sessions, limit',
};

const TEXT_CLAMP = 200;

/** Turns the agent's patch into the settings it would make, or the refusal that keeps the card from being raised. */
export function planSettingsChange(
  current: AppSettingsValues,
  patch: SettingsPatchInput,
  dirs: ReadonlyMap<string, string>,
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
  if (resolved.memory !== undefined) {
    draft.memory = { ...current.memory, ...resolved.memory };
  }
  if (resolved.knowledge !== undefined) {
    draft.knowledge = { ...current.knowledge, ...resolved.knowledge };
  }
  if (resolved.lessons !== undefined) {
    draft.lessons = { ...current.lessons, ...resolved.lessons };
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

  if (resolved.semanticSearch !== undefined) {
    draft.semanticSearch = {
      ...current.semanticSearch,
      enabled: resolved.semanticSearch.enabled,
    };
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
  return { ok: true, values: merged.data, changed };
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
  const summary = clamp(
    `Change settings: ${planned.changed.map((field) => LABELS[field]).join(', ')}`,
    160,
  );
  const notices = changeNotices(current, planned.values);
  return {
    input: {
      resource: 'settings',
      action: 'change',
      name: 'Settings',
      summary,
      primary: 'Apply',
      changes: planned.changed.flatMap((field) =>
        changeRowsOf(field, current, planned.values),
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
    list[index] = { ...existing, ...update };
  }
  for (const id of change.remove ?? []) {
    if (!list.some((item) => item.id === id)) {
      return { ok: false, message: `no item ${id} to remove` };
    }
    list = list.filter((item) => item.id !== id);
  }
  for (const input of change.add ?? []) {
    list.push({ ...defaults, id: randomUUID(), ...input });
  }
  return { ok: true, items: list };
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
  if (values.semanticSearch.enabled && !current.semanticSearch.enabled) {
    notices.push(
      'Search by meaning downloads its search model on this Mac when it is switched on.',
    );
  }
  for (const config of values.runConfigs) {
    const before = current.runConfigs.find((item) => item.id === config.id);
    if (config.approval === 'auto' && before?.approval !== 'auto') {
      notices.push(`${config.name} runs without asking`);
    }
  }
  return notices;
}

function changeRowsOf(
  field: AppSettingsField,
  current: AppSettingsValues,
  values: AppSettingsValues,
): ResourceCardChange[] {
  switch (field) {
    case 'runConfigs':
      return [
        listRow(LABELS.runConfigs, current.runConfigs, values.runConfigs),
      ];
    case 'fastActions':
      return [
        listRow(LABELS.fastActions, current.fastActions, values.fastActions),
      ];
    case 'configProfiles':
      return [profileRow(current.configProfiles, values.configProfiles)];
    case 'customInstructions':
      return [
        textRow(
          LABELS.customInstructions,
          current.customInstructions,
          values.customInstructions,
        ),
      ];
    case 'commandCenterInstructions':
      return [
        textRow(
          LABELS.commandCenterInstructions,
          current.commandCenterInstructions,
          values.commandCenterInstructions,
        ),
      ];
    case 'replyLanguage':
      return [
        textRow(
          LABELS.replyLanguage,
          current.replyLanguage,
          values.replyLanguage,
        ),
      ];
    case 'theme':
      return [textRow(LABELS.theme, current.theme, values.theme)];
    case 'memory':
      return [
        ...flagRow('Memory', current.memory.enabled, values.memory.enabled),
        ...flagRow(
          'Memory writes',
          current.memory.agentWrites,
          values.memory.agentWrites,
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
        ),
      ];
    case 'semanticSearch':
      return [
        textRow(
          LABELS.semanticSearch,
          onOff(current.semanticSearch.enabled),
          onOff(values.semanticSearch.enabled),
        ),
      ];
    case 'lessons':
      return flagRow('Lessons', current.lessons.mode, values.lessons.mode);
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
  }
}

function listRow(
  label: string,
  before: readonly { name: string }[],
  after: readonly { name: string }[],
): ResourceCardChange {
  return textRow(
    label,
    before.map((item) => item.name).join(', '),
    after.map((item) => item.name).join(', '),
  );
}

function flagRow(
  label: string,
  before: unknown,
  after: unknown,
): ResourceCardChange[] {
  if (isDeepStrictEqual(before, after)) {
    return [];
  }
  return [textRow(label, String(before), String(after))];
}

function textRow(
  label: string,
  before: unknown,
  after: unknown,
): ResourceCardChange {
  const was = textOf(before);
  const becomes = textOf(after);
  return {
    label,
    was,
    becomes,
    tag: was === null ? 'added' : becomes === null ? 'removed' : 'changed',
  };
}

function textOf(value: unknown): string | null {
  const text = String(value);
  return text === '' ? null : clamp(text, TEXT_CLAMP);
}

function clamp(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}

function profileRow(
  before: readonly { id: string; name: string }[],
  after: readonly { id: string; name: string; dir: string }[],
): ResourceCardChange {
  const known = new Set(before.map((profile) => profile.id));
  return textRow(
    LABELS.configProfiles,
    before.map((profile) => profile.name).join(', '),
    after
      .map((profile) =>
        known.has(profile.id)
          ? profile.name
          : `${profile.name} (${profile.dir})`,
      )
      .join(', '),
  );
}

function onOff(on: boolean): string {
  return on ? 'on' : 'off';
}
