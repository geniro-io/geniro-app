import { mkdir, readFile, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';

import { asRecord } from '../../utils/json-util';
import {
  isFileThere,
  OwnFiles,
  type OwnRoot,
  OwnSettings,
  type SettingsChange,
  type SettingsValues,
  type SettingValue,
  settingValueSchema,
} from '../own-files';
import {
  CODEX_CONFIG_FILE_NAME,
  CODEX_METHODS,
  CODEX_USER_LAYER_TYPE,
} from './codex.const';

/** What a config key holds, for the keys a server may get. */
const KEYS: Readonly<Record<string, 'string' | 'number' | 'list'>> = {
  model: 'string',
  model_reasoning_effort: 'string',
  model_reasoning_summary: 'string',
  model_verbosity: 'string',
  personality: 'string',
  web_search: 'string',
  project_doc_max_bytes: 'number',
  project_doc_fallback_filenames: 'list',
};
/** Named for the provider they are of. */
const PROVIDER_KEYS = [
  'model',
  'model_reasoning_effort',
  'model_reasoning_summary',
  'model_verbosity',
];
const SHARED_ID = 'agents';

export type CodexConfigAsk = (
  method: string,
  params: unknown,
) => Promise<
  { ok: true; result: unknown } | { ok: false; message: string } | null
>;

export class CodexOwnFiles extends OwnFiles {
  readonly roots: readonly OwnRoot[];
  override readonly settings: OwnSettings;

  constructor(codexHome: string, sharedHome: string, ask: CodexConfigAsk) {
    super();
    this.roots = [
      {
        id: 'codex',
        dir: codexHome,
        entries: [
          { path: 'AGENTS.md', kind: 'file', noun: 'instruction file' },
          {
            path: 'AGENTS.override.md',
            kind: 'file',
            noun: 'instruction file',
          },
          {
            path: 'skills',
            kind: 'tree',
            noun: 'skill',
            byFolder: true,
            vendor: ['.system'],
          },
          { path: 'prompts', kind: 'tree', noun: 'prompt' },
          { path: 'rules', kind: 'tree', noun: 'rule' },
        ],
      },
      {
        id: SHARED_ID,
        dir: sharedHome,
        entries: [
          { path: 'skills', kind: 'tree', noun: 'skill', byFolder: true },
        ],
      },
    ];
    this.settings = new CodexOwnSettings(codexHome, ask);
  }
}

class CodexOwnSettings extends OwnSettings {
  readonly id = 'codex';
  readonly file = 'Codex config.toml';
  /** Asking codex starts it, so it is asked again only once the file changed. */
  private kept: { stamp: string; config: Record<string, unknown> } | null =
    null;

  constructor(
    private readonly codexHome: string,
    private readonly ask: CodexConfigAsk,
  ) {
    super();
  }

  async read(): Promise<SettingsValues & { stayed: string[] }> {
    const config = await this.userConfig();
    const values = allowed(this, config);
    const stayed: string[] = [];
    const provider = config.model_provider;
    if (typeof provider === 'string' && provider !== 'openai') {
      const theirs = PROVIDER_KEYS.filter((key) => key in values);
      for (const key of theirs) {
        delete values[key];
      }
      if (theirs.length > 0) {
        stayed.push(
          'The model in Codex config.toml is your own provider’s, so it stayed.',
        );
      }
    }
    return { values, lists: {}, stayed };
  }

  allows(key: string, value: SettingValue): boolean {
    const kind = KEYS[key];
    return kind === 'list'
      ? Array.isArray(value)
      : kind !== undefined && typeof value === kind;
  }

  allowsList(): boolean {
    return false;
  }

  isThere(): Promise<boolean> {
    return isFileThere(this.path);
  }

  async dropEmpty(): Promise<void> {
    const text = await readFile(this.path, 'utf8').catch(() => null);
    if (text?.trim() === '') {
      await rm(this.path);
    }
  }

  private get path(): string {
    return join(this.codexHome, CODEX_CONFIG_FILE_NAME);
  }

  async current(): Promise<SettingsValues> {
    return { values: allowed(this, await this.userConfig()), lists: {} };
  }

  async write({ set }: SettingsChange): Promise<Record<string, string>> {
    const refused: Record<string, string> = {};
    await mkdir(this.codexHome, { recursive: true });
    for (const [keyPath, value] of Object.entries(set)) {
      const reply = await this.ask(CODEX_METHODS.configValueWrite, {
        keyPath,
        value,
        mergeStrategy: 'replace',
      });
      if (reply === null) {
        throw new Error(
          'Codex did not answer the request to change its config',
        );
      }
      if (!reply.ok) {
        refused[keyPath] = reply.message.trim();
      }
    }
    this.kept = null;
    return refused;
  }

  /** The keys the user's own `config.toml` sets, never the effective config. */
  private async userConfig(): Promise<Record<string, unknown>> {
    const file = await stat(join(this.codexHome, CODEX_CONFIG_FILE_NAME)).catch(
      (error: unknown) => {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
          return null;
        }
        throw error;
      },
    );
    if (file === null) {
      return {};
    }
    const stamp = `${file.mtimeMs}:${file.size}`;
    if (this.kept?.stamp === stamp) {
      return this.kept.config;
    }
    const reply = await this.ask(CODEX_METHODS.configRead, {
      includeLayers: true,
    });
    if (reply?.ok !== true) {
      throw new Error(
        reply?.message ?? 'Codex did not say what its config holds',
      );
    }
    const layers = asRecord(reply.result)?.layers;
    const user = (Array.isArray(layers) ? (layers as unknown[]) : []).find(
      (layer) => {
        const name = asRecord(asRecord(layer)?.name);
        return name?.type === CODEX_USER_LAYER_TYPE && !name.profile;
      },
    );
    const config = asRecord(asRecord(user)?.config) ?? {};
    this.kept = { stamp, config };
    return config;
  }
}

function allowed(
  settings: OwnSettings,
  config: Record<string, unknown>,
): SettingsValues['values'] {
  const values: SettingsValues['values'] = {};
  for (const key of Object.keys(KEYS)) {
    const value = settingValueSchema.safeParse(config[key]);
    if (value.success && settings.allows(key, value.data)) {
      values[key] = value.data;
    }
  }
  return values;
}
