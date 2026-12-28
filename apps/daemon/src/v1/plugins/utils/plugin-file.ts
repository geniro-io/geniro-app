import { realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';

import { Document, isMap, parseDocument } from 'yaml';
import type { z } from 'zod';

import { MAX_UI_COMPONENTS } from '../../agents/chat.types';
import { childRefs } from '../../agents/utils/a2ui/a2ui-apply';
import { readA2uiMessages } from '../../agents/utils/a2ui/a2ui-validate';
import {
  type Plugin,
  PLUGIN_BUTTON_TIMEOUT_MINUTES_MAX,
  PLUGIN_FORMAT,
  PLUGIN_INPUT_PREFIX,
  PLUGIN_PLACES,
  PLUGIN_REFUSED_COMPONENTS,
  PLUGIN_STEP_TIMEOUT_MS,
  type PluginButtonFile,
  type PluginButtonWire,
  type PluginFile,
  PluginFileSchema,
  type PluginPlace,
  type PluginScheduleFile,
  type PluginStepFile,
} from '../plugins.types';
import { readPluginSite } from './plugin-sites';

export type PluginFileInput = z.input<typeof PluginFileSchema>;

export type PluginRead =
  { ok: true; plugin: Plugin } | { ok: false; error: string };

const VIEW_SURFACE_ID = 'plugin';
const KEY_ORDER = [
  'format',
  'name',
  'enabled',
  'folders',
  'refresh_minutes',
  'timeout_seconds',
  'command',
  'page',
  'sites',
  'view',
  'summary',
  'places',
  'buttons',
  'schedule',
  'message',
] as const satisfies readonly (keyof PluginFile)[];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** `~` expanded, then symlinks resolved when the folder exists; null for a relative path. */
export function resolvePluginFolder(folder: string): string | null {
  const expanded =
    folder === '~'
      ? homedir()
      : folder.startsWith('~/')
        ? join(homedir(), folder.slice(2))
        : folder;
  if (!isAbsolute(expanded)) {
    return null;
  }
  const absolute = resolve(expanded);
  try {
    return realpathSync(absolute);
  } catch {
    return absolute;
  }
}

/**
 * The view checked as `show_ui` checks a surface, plus what a plugin may not
 * do: no input component, no overlay, and every button event names a
 * declared button. Answers the first refusal as `<pointer>: <reason>`.
 */
export function pluginViewError(
  view: readonly Record<string, unknown>[],
  buttonIds: ReadonlySet<string>,
): string | null {
  if (view.length > MAX_UI_COMPONENTS) {
    return `/view: at most ${MAX_UI_COMPONENTS} components`;
  }
  const reading = readA2uiMessages([
    {
      version: '1.0',
      createSurface: {
        surfaceId: VIEW_SURFACE_ID,
        components: view,
        dataModel: { data: null },
      },
    },
  ]);
  if (!reading.ok) {
    return reading.error.replace(
      /^\/messages\/0\/createSurface\/components/,
      '/view',
    );
  }
  if (!view.some((component) => component.id === 'root')) {
    return '/view: one component must have the id "root"';
  }
  for (const [index, component] of view.entries()) {
    const kind = component.component;
    if (
      typeof kind === 'string' &&
      (PLUGIN_REFUSED_COMPONENTS as readonly string[]).includes(kind)
    ) {
      return `/view/${index}/component: a plugin view shows data only; ${kind} is not allowed`;
    }
    const action = component.action;
    if (kind === 'Button' && isRecord(action) && isRecord(action.event)) {
      const name = action.event.name;
      if (typeof name !== 'string' || !buttonIds.has(name)) {
        return `/view/${index}/action/event/name: names no button in \`buttons\` (${[...buttonIds].join(', ') || 'none declared'})`;
      }
    }
  }
  return null;
}

/**
 * The view Buttons a list template repeats in every row, each by its index in
 * the view and the plugin button it presses. A press carries no row, so every
 * one of them would act on the same data.
 */
export function pluginRowButtons(
  view: readonly Record<string, unknown>[],
): { index: number; buttonId: string }[] {
  const byId = new Map(view.map((component) => [component.id, component]));
  const inRow = new Set<string>();
  const pending = view.flatMap(({ children }) =>
    isRecord(children) && typeof children.componentId === 'string'
      ? [children.componentId]
      : [],
  );
  for (let id = pending.pop(); id !== undefined; id = pending.pop()) {
    if (inRow.has(id)) {
      continue;
    }
    inRow.add(id);
    pending.push(...childRefs(byId.get(id) ?? {}).map((ref) => ref.id));
  }
  return view.flatMap((component, index) => {
    const event = isRecord(component.action) ? component.action.event : null;
    return inRow.has(String(component.id)) &&
      isRecord(event) &&
      typeof event.name === 'string'
      ? [{ index, buttonId: event.name }]
      : [];
  });
}

export function pluginButtonWire({
  id,
  command,
  confirm,
  env,
}: PluginButtonFile): PluginButtonWire {
  return { id, command: command ?? null, confirm, env: env ?? {} };
}

/** The button Geniro itself offers as Check now, on the schedule's or the message's behalf. */
export function pluginCheckButton(
  plugin: Pick<PluginFile, 'schedule' | 'message' | 'buttons'>,
): PluginButtonFile | null {
  const id = plugin.schedule?.press ?? plugin.message?.from;
  return plugin.buttons.find((button) => button.id === id) ?? null;
}

/** Every agent step of a plugin, with the button it belongs to. */
export function pluginSteps(
  plugin: Pick<PluginFile, 'buttons'>,
): { buttonId: string; step: PluginStepFile }[] {
  return plugin.buttons.flatMap(({ id, agent }) =>
    (agent ?? []).map((step) => ({ buttonId: id, step })),
  );
}

/** Where a plugin asks to stand besides the Plugins tab: both places for a summary that names none. */
export function pluginPlaces(
  plugin: Pick<PluginFile, 'summary' | 'places'>,
): PluginPlace[] {
  return plugin.summary === undefined
    ? []
    : PLUGIN_PLACES.filter(
        (place) => plugin.places === undefined || plugin.places.includes(place),
      );
}

function leavesFolder(path: string): boolean {
  return (
    path.startsWith('/') ||
    path.split('/').some((part) => part === '' || part === '.' || part === '..')
  );
}

function pagePathError(page: string): string | null {
  if (!/\.html$/i.test(page)) {
    return '/page: must name an .html file';
  }
  return leavesFolder(page)
    ? "/page: must be a path inside the plugin's folder"
    : null;
}

function stepError(button: PluginButtonFile, at: string): string | null {
  const steps = button.agent ?? [];
  if (button.command === undefined && steps.length !== 1) {
    return steps.length === 0
      ? `${at}: give a command, an agent step or both`
      : `${at}/command: with several agent steps a command must put their answers together`;
  }
  const stepMinutes = PLUGIN_STEP_TIMEOUT_MS / 60_000;
  const left = PLUGIN_BUTTON_TIMEOUT_MINUTES_MAX - steps.length * stepMinutes;
  if (button.command !== undefined && button.timeout_minutes > left) {
    return `${at}/timeout_minutes: at most ${left} here, since a press ends within ${PLUGIN_BUTTON_TIMEOUT_MINUTES_MAX} and each agent step may take ${stepMinutes}`;
  }
  const ids = new Set<string>();
  for (const [index, step] of steps.entries()) {
    const stepAt = `${at}/agent/${index}`;
    if (ids.has(step.id)) {
      return `${stepAt}/id: "${step.id}" is used by another step`;
    }
    ids.add(step.id);
    for (const field of ['prompt', 'result'] as const) {
      if (leavesFolder(step[field])) {
        return `${stepAt}/${field}: must be a path inside the plugin's folder`;
      }
    }
  }
  return null;
}

/** Whether Geniro may press this button with nobody there: it asks nothing and needs no row. */
function pressedAloneError(
  file: PluginFile,
  id: string,
  at: string,
): string | null {
  const button = file.buttons.find((candidate) => candidate.id === id);
  if (button === undefined) {
    return `${at}: names no button in \`buttons\``;
  }
  if (button.confirm) {
    return `${at}: a button with confirm: true needs a person to confirm it`;
  }
  return Object.keys(button.env ?? {}).length > 0
    ? `${at}: a button with env needs the row or the data the user pressed on`
    : null;
}

function messageError({ message, buttons }: PluginFile): string | null {
  if (message === undefined) {
    return null;
  }
  for (const [index, { press }] of message.buttons.entries()) {
    const at = `/message/buttons/${index}/press`;
    const button = buttons.find((candidate) => candidate.id === press);
    if (button === undefined) {
      return `${at}: names no button in \`buttons\``;
    }
    for (const source of Object.values(button.env ?? {})) {
      if (source.startsWith(PLUGIN_INPUT_PREFIX)) {
        return `${at}: a button of the message takes no typed text`;
      }
      if (
        source.split('/').includes('*') &&
        !source.startsWith(`${message.items}/*`)
      ) {
        return `${at}: * must be a row of the message, as in ${message.items}/*/id`;
      }
    }
  }
  return null;
}

function buttonSourceError(file: PluginFile): string | null {
  const ofMessage = new Set(file.message?.buttons.map(({ press }) => press));
  for (const [index, button] of file.buttons.entries()) {
    const wrongStep = stepError(button, `/buttons/${index}`);
    if (wrongStep !== null) {
      return wrongStep;
    }
    for (const [name, source] of Object.entries(button.env ?? {})) {
      const at = `/buttons/${index}/env/${name}`;
      const rows = source.split('/').filter((part) => part === '*').length;
      const typed = source.startsWith(PLUGIN_INPUT_PREFIX);
      if (file.page === undefined && rows > 0 && !ofMessage.has(button.id)) {
        return `${at}: * is the row pressed, which only a plugin with a page or a button of its message can say`;
      }
      if (file.page === undefined && typed) {
        return `${at}: input: is a field of the page, and this plugin has none`;
      }
      if (rows > 1) {
        return `${at}: at most one *`;
      }
      if (typed && !button.confirm) {
        return `${at}: a button that takes typed text must have confirm: true, where Geniro shows it`;
      }
    }
  }
  return null;
}

/** What the fields say of each other, past what each one is. */
function manifestError(file: PluginFile): string | null {
  if ((file.page === undefined) === (file.view === undefined)) {
    return file.page === undefined
      ? '/: give either view or page'
      : '/: give view or page, not both';
  }
  if (file.sites !== undefined && file.page === undefined) {
    return '/sites: only a plugin with a page reaches sites';
  }
  for (const [index, entry] of (file.sites ?? []).entries()) {
    const read = readPluginSite(entry);
    if (!read.ok) {
      return `/sites/${index}: ${read.error}`;
    }
  }
  if (file.places !== undefined && file.summary === undefined) {
    return '/places: a plugin stands there by its summary, and this one has none';
  }
  return (
    (file.page === undefined ? null : pagePathError(file.page)) ??
    buttonSourceError(file) ??
    (file.schedule === undefined
      ? null
      : pressedAloneError(file, file.schedule.press, '/schedule/press')) ??
    (file.message === undefined
      ? null
      : pressedAloneError(file, file.message.from, '/message/from')) ??
    (file.schedule !== undefined &&
    file.message !== undefined &&
    file.schedule.press !== file.message.from
      ? '/message/from: must be the button schedule.press names, or its runs would write no message'
      : null) ??
    messageError(file)
  );
}

/** A plugin's fields checked whole, with its folders resolved. */
export function readPluginValue(value: unknown): PluginRead {
  if (
    isRecord(value) &&
    Number.isInteger(value.format) &&
    value.format !== PLUGIN_FORMAT
  ) {
    return {
      ok: false,
      error: `/format: this plugin was made for a newer Geniro (format ${String(value.format)})`,
    };
  }
  const parsed = PluginFileSchema.safeParse(value ?? {});
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const pointer =
      issue === undefined || issue.path.length === 0
        ? '/'
        : `/${issue.path.map(String).join('/')}`;
    return { ok: false, error: `${pointer}: ${issue?.message ?? 'invalid'}` };
  }
  const file = parsed.data;
  const ids = new Set<string>();
  for (const [index, button] of file.buttons.entries()) {
    if (ids.has(button.id)) {
      return {
        ok: false,
        error: `/buttons/${index}/id: "${button.id}" is used by another button`,
      };
    }
    ids.add(button.id);
  }
  const fileError =
    manifestError(file) ??
    (file.view === undefined ? null : pluginViewError(file.view, ids));
  if (fileError !== null) {
    return { ok: false, error: fileError };
  }
  const resolvedFolders: string[] = [];
  for (const [index, folder] of file.folders.entries()) {
    const resolved = resolvePluginFolder(folder);
    if (resolved === null) {
      return {
        ok: false,
        error: `/folders/${index}: must be an absolute path or start with ~/`,
      };
    }
    resolvedFolders.push(resolved);
  }
  return { ok: true, plugin: { ...file, resolvedFolders } };
}

/** The text as YAML. A value like `*.example.com` without quotes is an alias, which fails only as it is read out. */
function yamlValue(
  text: string,
): { ok: true; value: unknown } | { ok: false; error: string } {
  const doc = parseDocument(text);
  if (doc.errors.length > 0) {
    return { ok: false, error: doc.errors[0]!.message };
  }
  try {
    return { ok: true, value: doc.toJS() };
  } catch (error) {
    return {
      ok: false,
      error: `${(error as Error).message}; a value that starts with * needs quotes, as in "*.example.com"`,
    };
  }
}

/** One plugin file's text read and checked; never throws. */
export function readPluginText(text: string): PluginRead {
  const read = yamlValue(text);
  return read.ok
    ? readPluginValue(read.value)
    : { ok: false, error: `/: YAML parse error: ${read.error}` };
}

/**
 * The file's text for `input`, merged into `existing` when it is a YAML map
 * so the user's comments on untouched keys survive. Keys `input` leaves out
 * are removed.
 */
export function pluginFileText(
  input: PluginFileInput,
  existing?: string | null,
): string {
  const plain = JSON.parse(JSON.stringify(input)) as Record<string, unknown>;
  const ordered: Record<string, unknown> = {};
  for (const key of KEY_ORDER) {
    if (plain[key] !== undefined) {
      ordered[key] = plain[key];
    }
  }
  if (existing) {
    const doc = parseDocument(existing);
    const read = yamlValue(existing);
    if (read.ok && isMap(doc.contents)) {
      const current = read.value as Record<string, unknown>;
      for (const key of Object.keys(current)) {
        if (ordered[key] === undefined) {
          doc.delete(key);
        }
      }
      for (const key of KEY_ORDER) {
        if (
          ordered[key] !== undefined &&
          JSON.stringify(current[key]) !== JSON.stringify(ordered[key])
        ) {
          doc.set(key, ordered[key]);
        }
      }
      return doc.toString();
    }
  }
  return new Document(ordered).toString();
}

/** The top-level keys a plugin file's text holds as written, or {} when it is no YAML map. */
export function pluginFileFields(text: string): Record<string, unknown> {
  const read = yamlValue(text);
  return read.ok && isRecord(read.value) ? read.value : {};
}

/** What the user switches in Geniro itself, never the plugin's author. */
export interface PluginSettingsChange {
  enabled?: boolean;
  folders?: string[];
  places?: PluginPlace[];
  schedule?: Partial<Pick<PluginScheduleFile, 'on' | 'days' | 'times'>>;
}

/** `text` with only those settings changed, comments kept. */
export function withPluginSettings(
  text: string,
  change: PluginSettingsChange,
): string {
  const doc = parseDocument(text);
  if (change.enabled !== undefined) {
    doc.set('enabled', change.enabled);
  }
  if (change.folders !== undefined) {
    doc.set('folders', change.folders);
  }
  if (change.places !== undefined) {
    doc.set('places', change.places);
  }
  for (const [key, value] of Object.entries(change.schedule ?? {})) {
    if (value !== undefined) {
      doc.setIn(['schedule', key], value);
    }
  }
  return doc.toString();
}

/** `text` without `places` and when it runs by itself, which change nothing about what runs or what is drawn. */
export function withoutPluginSettings(text: string): string {
  const doc = parseDocument(text);
  if (doc.errors.length > 0 || !isMap(doc.contents)) {
    return text;
  }
  doc.delete('places');
  if (isMap(doc.get('schedule'))) {
    for (const key of ['on', 'days', 'times']) {
      doc.deleteIn(['schedule', key]);
    }
  }
  return doc.toString();
}
