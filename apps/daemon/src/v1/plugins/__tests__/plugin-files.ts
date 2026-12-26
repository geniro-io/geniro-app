import type { PluginFiles } from '../utils/plugin-folder';

/** A plugin's files out of their texts; a bare text is a folder holding `plugin.yaml` alone. */
export function pluginFiles(
  texts: string | Record<string, string | Buffer>,
): PluginFiles {
  return new Map(
    Object.entries(
      typeof texts === 'string' ? { 'plugin.yaml': texts } : texts,
    ).map(([path, bytes]) => [
      path,
      { bytes: Buffer.from(bytes), executable: false },
    ]),
  );
}
