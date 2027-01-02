import { mkdir, readFile, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { atomicWrite } from '../../../../utils/atomic-file';
import { asRecord } from '../../utils/json-util';
import type { AgentCommandOptions } from '../adapter.types';
import {
  isFileThere,
  type Marketplace,
  OwnFiles,
  OwnPlugins,
  type OwnRoot,
  OwnSettings,
  type SettingsChange,
  type SettingsValues,
  type SettingValue,
  settingValueSchema,
} from '../own-files';
import {
  CLAUDE_BUILTIN_PLUGIN_SUFFIX,
  CLAUDE_INSTALLED_PLUGINS_FILE,
  CLAUDE_INSTALLED_PLUGINS_KEY,
  CLAUDE_KNOWN_MARKETPLACES_FILE,
  CLAUDE_PROFILE_SETTINGS_FILE,
} from './claude.const';
import { enabledPluginKeys } from './utils/claude-plugin-mcp.utils';

const TEXT_KEYS = ['model', 'outputStyle', 'language', 'effortLevel'];
const SWITCH_KEYS = ['alwaysThinkingEnabled', 'includeCoAuthoredBy'];
const OBJECT_KEYS = ['attribution'];
const VALUE_KEYS = [...TEXT_KEYS, ...SWITCH_KEYS, ...OBJECT_KEYS];
const LIST_KEYS = ['permissions.allow', 'permissions.ask', 'permissions.deny'];
/** A rule that names a folder of this computer means nothing on another one. */
const HERE_ONLY =
  /\(\/\/|\/(Users|Volumes|Library|Applications|private|opt\/homebrew|var\/folders)\//;
/** Where a profile's env sends the model elsewhere, its model names are that provider's. */
const OWN_PROVIDER_ENV = [
  'ANTHROPIC_BASE_URL',
  'CLAUDE_CODE_USE_BEDROCK',
  'CLAUDE_CODE_USE_VERTEX',
  'CLAUDE_CODE_USE_FOUNDRY',
];
const PLUGIN_NAME = '[A-Za-z0-9][A-Za-z0-9._-]{0,99}';
const MARKETPLACE_NAME = new RegExp(`^${PLUGIN_NAME}$`);
const PLUGIN_ID = new RegExp(`^${PLUGIN_NAME}@${PLUGIN_NAME}$`);
const GITHUB_SOURCE =
  /^[A-Za-z0-9][\w.-]*\/[A-Za-z0-9][\w.-]*(@[A-Za-z0-9][\w./-]*)?$/;
const SSH_SOURCE =
  /^[A-Za-z0-9][\w.-]*@[A-Za-z0-9][\w.-]*:[\w./~-]+(#[A-Za-z0-9][\w./-]*)?$/;

/** A `claude` command: what it said, or null when it did not answer at all. */
export type ClaudePluginRunner = (args: string[]) => Promise<string | null>;

/** A marketplace is cloned by git, which may never stop to ask for a password. */
export const CLAUDE_PLUGIN_COMMAND: AgentCommandOptions = {
  processGroup: true,
  captureDiagnosis: true,
  timeoutMs: 5 * 60_000,
  env: { GIT_TERMINAL_PROMPT: '0', GIT_SSH_COMMAND: 'ssh -o BatchMode=yes' },
};

export class ClaudeOwnFiles extends OwnFiles {
  readonly roots: readonly OwnRoot[];
  override readonly settings: OwnSettings;
  override readonly plugins: OwnPlugins;

  constructor(profile: string, home: string, run: ClaudePluginRunner) {
    super();
    this.roots = [
      {
        id: 'claude',
        dir: profile,
        entries: [
          { path: 'CLAUDE.md', kind: 'file', noun: 'instruction file' },
          { path: 'rules', kind: 'tree', noun: 'rule' },
          { path: 'skills', kind: 'tree', noun: 'skill', byFolder: true },
          { path: 'agents', kind: 'tree', noun: 'agent' },
          { path: 'commands', kind: 'tree', noun: 'command' },
          { path: 'output-styles', kind: 'tree', noun: 'output style' },
        ],
      },
    ];
    this.settings = new ClaudeOwnSettings(profile, home);
    this.plugins = new ClaudeOwnPlugins(profile, run);
  }
}

class ClaudeOwnSettings extends OwnSettings {
  readonly id = 'claude';
  readonly file = 'Claude settings.json';
  private readonly path: string;

  constructor(
    profile: string,
    private readonly home: string,
  ) {
    super();
    this.path = join(profile, CLAUDE_PROFILE_SETTINGS_FILE);
  }

  async read(): Promise<SettingsValues & { stayed: string[] }> {
    const json = await this.json();
    const { values, lists } = this.allowed(json);
    const stayed: string[] = [];
    const env = asRecord(json.env) ?? {};
    if (values.model !== undefined && OWN_PROVIDER_ENV.some((k) => k in env)) {
      delete values.model;
      stayed.push(
        'The model in Claude settings.json is your own provider’s, so it stayed.',
      );
    }
    let here = 0;
    for (const [key, items] of Object.entries(lists)) {
      lists[key] = items.filter(
        (rule) => !HERE_ONLY.test(rule) && !rule.includes(`${this.home}/`),
      );
      here += items.length - lists[key].length;
    }
    if (here > 0) {
      stayed.push(
        `${here === 1 ? '1 permission rule names' : `${here} permission rules name`} folders of this Mac, so stayed.`,
      );
    }
    return { values, lists, stayed };
  }

  allows(key: string, value: SettingValue): boolean {
    if (TEXT_KEYS.includes(key)) {
      return typeof value === 'string';
    }
    if (SWITCH_KEYS.includes(key)) {
      return typeof value === 'boolean';
    }
    return (
      OBJECT_KEYS.includes(key) &&
      typeof value === 'object' &&
      !Array.isArray(value)
    );
  }

  allowsList(key: string): boolean {
    return LIST_KEYS.includes(key);
  }

  isThere(): Promise<boolean> {
    return isFileThere(this.path);
  }

  async dropEmpty(): Promise<void> {
    if ((await this.isThere()) && Object.keys(await this.json()).length === 0) {
      await rm(this.path);
    }
  }

  async current(): Promise<SettingsValues> {
    return this.allowed(await this.json());
  }

  async write({
    set,
    add,
    remove,
  }: SettingsChange): Promise<Record<string, string>> {
    const json = await this.json();
    for (const [key, value] of Object.entries(set)) {
      if (value === null) {
        delete json[key];
      } else {
        json[key] = value;
      }
    }
    const permissions = { ...asRecord(json.permissions) };
    for (const key of new Set([...Object.keys(add), ...Object.keys(remove)])) {
      const name = key.slice('permissions.'.length);
      const gone = new Set(remove[key]);
      const items = [
        ...(Array.isArray(permissions[name])
          ? (permissions[name] as unknown[])
          : []
        ).filter((item) => typeof item !== 'string' || !gone.has(item)),
        ...(add[key] ?? []),
      ];
      if (items.length === 0) {
        delete permissions[name];
      } else {
        permissions[name] = items;
      }
    }
    if (Object.keys(permissions).length === 0) {
      delete json.permissions;
    } else {
      json.permissions = permissions;
    }
    await mkdir(dirname(this.path), { recursive: true });
    await atomicWrite(this.path, `${JSON.stringify(json, null, 2)}\n`, {
      preserveTarget: { fallbackMode: 0o600 },
    });
    return {};
  }

  private allowed(json: Record<string, unknown>): SettingsValues {
    const values: SettingsValues['values'] = {};
    for (const key of VALUE_KEYS) {
      const value = settingValueSchema.safeParse(json[key]);
      if (value.success && this.allows(key, value.data)) {
        values[key] = value.data;
      }
    }
    const permissions = asRecord(json.permissions) ?? {};
    const lists: SettingsValues['lists'] = {};
    for (const key of LIST_KEYS) {
      const items = permissions[key.slice('permissions.'.length)];
      if (Array.isArray(items)) {
        lists[key] = items.filter((item) => typeof item === 'string');
      }
    }
    return { values, lists };
  }

  /** A file that is there and no JSON is never written over. */
  private async json(): Promise<Record<string, unknown>> {
    const text = await readIfThere(this.path);
    if (text === null) {
      return {};
    }
    const json = asRecord(JSON.parse(text));
    if (json === null) {
      throw new Error(`${this.path} holds no settings object`);
    }
    return json;
  }
}

class ClaudeOwnPlugins extends OwnPlugins {
  readonly id = 'claude';

  constructor(
    private readonly profile: string,
    private readonly run: ClaudePluginRunner,
  ) {
    super();
  }

  async read(): Promise<{
    marketplaces: Marketplace[];
    plugins: string[];
    stayed: string[];
  }> {
    const settings = await this.file(CLAUDE_PROFILE_SETTINGS_FILE);
    const known = await this.file(CLAUDE_KNOWN_MARKETPLACES_FILE);
    const installed = await this.userInstalled();
    const marketplaces = new Map<string, Marketplace>();
    const plugins: string[] = [];
    const stayed: string[] = [];
    for (const plugin of enabledPluginKeys(settings).toSorted()) {
      const name = plugin.slice(plugin.lastIndexOf('@') + 1);
      const recorded = asRecord(known[name]);
      if (plugin.endsWith(CLAUDE_BUILTIN_PLUGIN_SUFFIX) || recorded === null) {
        continue;
      }
      const source = sourceOf(recorded.source);
      const marketplace = { name, source: source ?? '' };
      // A folder's plugin runs without being installed, so it is told of first.
      if (source === null || !this.allows(marketplace)) {
        stayed.push(
          `The plugin ${plugin} stayed: a server cannot get its marketplace (a folder on this Mac, or an address with a sign-in or a query in it).`,
        );
      } else if (installed.includes(plugin)) {
        marketplaces.set(name, marketplace);
        plugins.push(plugin);
      }
    }
    return { marketplaces: [...marketplaces.values()], plugins, stayed };
  }

  allows({ name, source }: Marketplace): boolean {
    if (!MARKETPLACE_NAME.test(name) || /[\s\p{Cc}]/u.test(source)) {
      return false;
    }
    if (GITHUB_SOURCE.test(source) || SSH_SOURCE.test(source)) {
      return true;
    }
    if (!URL.canParse(source)) {
      return false;
    }
    const { protocol, username, password, search, hash } = new URL(source);
    return (
      `${password}${search}${hash}` === '' &&
      (protocol === 'ssh:' || (protocol === 'https:' && username === ''))
    );
  }

  allowsPlugin(plugin: string): boolean {
    return PLUGIN_ID.test(plugin);
  }

  async installed(): Promise<{ marketplaces: string[]; plugins: string[] }> {
    return {
      marketplaces: Object.keys(
        await this.file(CLAUDE_KNOWN_MARKETPLACES_FILE),
      ),
      plugins: await this.userInstalled(),
    };
  }

  async addMarketplace({ name, source }: Marketplace): Promise<void> {
    const said = await this.run([
      'plugin',
      'marketplace',
      'add',
      source,
      '--json',
    ]);
    if (!(await this.installed()).marketplaces.includes(name)) {
      throw new Error(wordsOf(said));
    }
  }

  async install(plugin: string): Promise<void> {
    const said = await this.run(['plugin', 'install', plugin, '--json']);
    if (!(await this.userInstalled()).includes(plugin)) {
      throw new Error(wordsOf(said));
    }
  }

  async uninstall(plugin: string): Promise<void> {
    const said = await this.run(['plugin', 'uninstall', plugin, '--json']);
    if ((await this.userInstalled()).includes(plugin)) {
      throw new Error(wordsOf(said));
    }
  }

  async removeMarketplace(name: string): Promise<void> {
    const said = await this.run([
      'plugin',
      'marketplace',
      'remove',
      name,
      '--json',
    ]);
    if ((await this.installed()).marketplaces.includes(name)) {
      throw new Error(wordsOf(said));
    }
  }

  private async userInstalled(): Promise<string[]> {
    const installed =
      asRecord(
        (await this.file(CLAUDE_INSTALLED_PLUGINS_FILE))[
          CLAUDE_INSTALLED_PLUGINS_KEY
        ],
      ) ?? {};
    return Object.entries(installed).flatMap(([plugin, installs]) =>
      Array.isArray(installs) &&
      installs.some((install) => asRecord(install)?.scope === 'user')
        ? [plugin]
        : [],
    );
  }

  private async file(name: string): Promise<Record<string, unknown>> {
    const text = await readIfThere(join(this.profile, name));
    return text === null ? {} : (asRecord(JSON.parse(text)) ?? {});
  }
}

/** What `marketplace add` takes for the source a profile recorded; null for one only this computer has. */
function sourceOf(recorded: unknown): string | null {
  const source = asRecord(recorded);
  const ref = typeof source?.ref === 'string' ? source.ref : null;
  if (source?.source === 'github' && typeof source.repo === 'string') {
    return ref === null ? source.repo : `${source.repo}@${ref}`;
  }
  if (source?.source === 'git' && typeof source.url === 'string') {
    return ref === null ? source.url : `${source.url}#${ref}`;
  }
  return source?.source === 'url' && typeof source.url === 'string'
    ? source.url
    : null;
}

function wordsOf(output: string | null): string {
  const line = output?.trim().split('\n').at(-1) ?? '';
  let said: Record<string, unknown> | null;
  try {
    said = asRecord(JSON.parse(line));
  } catch {
    said = null;
  }
  const words = said?.message ?? said?.error ?? line;
  return typeof words === 'string' && words !== ''
    ? words.slice(0, 300)
    : 'it did not answer';
}

async function readIfThere(path: string): Promise<string | null> {
  try {
    return await readFile(path, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return null;
    }
    throw error;
  }
}
