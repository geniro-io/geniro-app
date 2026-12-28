import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { PluginRecord } from '../entity/plugin-record.entity';
import { PLUGIN_RECORDS_MAX_BYTES } from '../plugins.types';

const RUN_DIR_PREFIX = 'geniro-plugin-';
/** The file of what this run may read of what the plugin keeps. */
const DATA_ENV = 'GENIRO_PLUGIN_DATA_FILE';
/** The file a button's command writes what to keep into. */
const SAVE_ENV = 'GENIRO_PLUGIN_SAVE_FILE';
/** The file of what the button's agent steps answered. */
const RESULT_ENV = 'GENIRO_PLUGIN_RESULT_FILE';

export type PluginRecordFields = Pick<
  PluginRecord,
  'key' | 'value' | 'projectId' | 'updatedAt'
>;

/** A kept value as a command and an agent step read it. */
export const recordData = ({
  key,
  value,
  projectId,
  updatedAt,
}: PluginRecordFields) => ({
  key,
  value: JSON.parse(value) as unknown,
  updatedAt: updatedAt.toISOString(),
  shared: projectId === '',
});

export interface PluginRunFiles {
  env: Record<string, string>;
  /** What the command left to keep. */
  saved: () => Promise<{ ok: true; text: string } | { ok: false }>;
}

/**
 * The files one command reads and writes, in a private folder of their own that
 * is gone once `work` ends. A command that only prints data gets nothing to
 * save into.
 */
export async function withPluginRunFiles<T>(
  given: {
    records: readonly PluginRecordFields[];
    saves: boolean;
    results?: Record<string, unknown>;
  },
  work: (files: PluginRunFiles) => Promise<T>,
): Promise<T> {
  const dir = await mkdtemp(join(tmpdir(), RUN_DIR_PREFIX));
  const env: Record<string, string> = {};
  const put = async (
    name: string,
    file: string,
    text: string,
  ): Promise<string> => {
    const path = join(dir, file);
    await writeFile(path, text, { mode: 0o600 });
    env[name] = path;
    return path;
  };
  try {
    await put(
      DATA_ENV,
      'data.json',
      JSON.stringify({ records: given.records.map(recordData) }),
    );
    if (given.results !== undefined) {
      await put(RESULT_ENV, 'result.json', JSON.stringify(given.results));
    }
    const save = given.saves ? await put(SAVE_ENV, 'save.jsonl', '') : null;
    return await work({
      env,
      saved: async () => {
        if (save === null) {
          return { ok: true, text: '' };
        }
        const { size } = await stat(save);
        return size > PLUGIN_RECORDS_MAX_BYTES * 2
          ? { ok: false }
          : { ok: true, text: await readFile(save, 'utf8') };
      },
    });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
