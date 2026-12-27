import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { PluginStoreService } from '../../plugins/services/plugin-store.service';
import { removePluginFolder } from '../../plugins/utils/plugin-folder';
import { pluginFolders } from './m0008-plugin-folders';

const TEXT = `# Ops owns this one
name: Deploys
folders:
  - /srv/deploys # prod
command: echo {}
view:
  - id: root
    component: Text
    text: hi
`;
const EDITED = TEXT.replace('echo {}', 'echo []');

describe('0008-plugin-folders', () => {
  let userDataDir: string;
  const backup = (path: string): string => path;

  beforeEach(() => {
    userDataDir = mkdtempSync(join(tmpdir(), 'geniro-m0008-'));
  });

  afterEach(async () => {
    await removePluginFolder(userDataDir);
  });

  const plugins = (...parts: string[]): string =>
    join(userDataDir, 'plugins', ...parts);
  const up = (): Promise<void> => pluginFolders.up({ userDataDir, backup });

  function writeOneFilePlugins(): void {
    mkdirSync(plugins('.approved'), { recursive: true });
    mkdirSync(plugins('.backups'));
    writeFileSync(plugins('approved.plugin.yaml'), TEXT);
    writeFileSync(plugins('.approved', 'approved.plugin.yaml'), TEXT);
    writeFileSync(plugins('changed.plugin.yaml'), EDITED);
    writeFileSync(plugins('.approved', 'changed.plugin.yaml'), TEXT);
    writeFileSync(plugins('draft.plugin.yaml'), TEXT);
    writeFileSync(plugins('broken.plugin.yaml'), 'name: [');
    writeFileSync(
      plugins('.backups', 'approved.2026-11-01T10-00-00.yaml'),
      'name: Old',
    );
    writeFileSync(plugins('notes.txt'), 'mine');
  }

  const statesNow = async (): Promise<Record<string, string>> =>
    Object.fromEntries(
      (await new PluginStoreService({ pluginsDir: plugins() }).list()).map(
        ({ slug, state }) => [slug, state],
      ),
    );
  const STATES = {
    approved: 'approved',
    broken: 'invalid',
    changed: 'changed',
    draft: 'unapproved',
  };

  it('gives every one-file plugin a folder with the same bytes and the same state', async () => {
    writeOneFilePlugins();

    await up();

    expect(await statesNow()).toEqual(STATES);
    expect(readFileSync(plugins('approved', 'plugin.yaml'), 'utf8')).toBe(TEXT);
    expect(readFileSync(plugins('changed', 'plugin.yaml'), 'utf8')).toBe(
      EDITED,
    );
    const changed = await new PluginStoreService({
      pluginsDir: plugins(),
    }).getOrThrow('changed');
    expect(changed.approved).toMatchObject({ text: TEXT, error: null });
  });

  it('keeps every original in .migrated, and what is no plugin and the backups where they were', async () => {
    writeOneFilePlugins();

    await up();

    expect(readdirSync(plugins('.migrated')).sort()).toEqual([
      '.approved',
      'approved.plugin.yaml',
      'broken.plugin.yaml',
      'changed.plugin.yaml',
      'draft.plugin.yaml',
    ]);
    expect(
      readFileSync(
        plugins('.migrated', '.approved', 'changed.plugin.yaml'),
        'utf8',
      ),
    ).toBe(TEXT);
    expect(readdirSync(plugins('.backups'))).toEqual([
      'approved.2026-11-01T10-00-00.yaml',
    ]);
    expect(readFileSync(plugins('notes.txt'), 'utf8')).toBe('mine');
  });

  it('moves the others when one name is a link to nothing or a folder, which was never a plugin', async () => {
    writeOneFilePlugins();
    symlinkSync(plugins('gone'), plugins('dangling.plugin.yaml'));
    mkdirSync(plugins('folder.plugin.yaml'));

    await up();

    expect(await statesNow()).toEqual(STATES);
    expect(readdirSync(plugins())).toEqual(
      expect.arrayContaining(['dangling.plugin.yaml', 'folder.plugin.yaml']),
    );
  });

  it('changes nothing when run again, an edit made since included', async () => {
    writeOneFilePlugins();
    await up();
    writeFileSync(plugins('draft', 'plugin.yaml'), EDITED);

    await up();

    expect(readFileSync(plugins('draft', 'plugin.yaml'), 'utf8')).toBe(EDITED);
    expect(await statesNow()).toEqual(STATES);
  });

  it('finishes a run cut short at any step with every state as it was, half-written folders written again', async () => {
    writeOneFilePlugins();
    await up();
    const moved = plugins('.migrated');

    // Cut after `approved` got its approved copy, before its old file was put away.
    writeFileSync(plugins('.approved', 'approved.plugin.yaml'), TEXT);
    // Cut after `changed` got its folder, before its old file was put away.
    writeFileSync(plugins('changed.plugin.yaml'), EDITED);
    // Cut with the folder of `draft` half written.
    await removePluginFolder(plugins('draft'));
    mkdirSync(plugins('draft.partial'));
    writeFileSync(plugins('draft.partial', 'plugin.yaml'), 'name: Dep');
    writeFileSync(plugins('draft.plugin.yaml'), TEXT);

    await up();

    expect(await statesNow()).toEqual(STATES);
    expect(readFileSync(plugins('draft', 'plugin.yaml'), 'utf8')).toBe(TEXT);
    expect(existsSync(plugins('draft.partial'))).toBe(false);
    expect(
      readdirSync(plugins()).filter((name) => name.endsWith('.plugin.yaml')),
    ).toEqual([]);
    expect(readdirSync(moved)).toContain('draft.plugin.yaml');
  });

  it('never shows a plugin without its approval when cut short: the approved copies move first', async () => {
    writeOneFilePlugins();
    mkdirSync(plugins('.migrated', '.approved'), { recursive: true });
    chmodSync(plugins('.migrated'), 0o555);
    try {
      await expect(up()).rejects.toThrow(/EACCES/);
      expect(await statesNow()).not.toMatchObject({ approved: 'unapproved' });
    } finally {
      chmodSync(plugins('.migrated'), 0o755);
    }

    await up();

    expect(await statesNow()).toEqual(STATES);
  });

  it('fails rather than records the step done when it cannot read the folder', async () => {
    writeOneFilePlugins();
    chmodSync(plugins(), 0o000);
    try {
      await expect(up()).rejects.toThrow(/EACCES/);
    } finally {
      chmodSync(plugins(), 0o755);
    }
  });

  it('creates nothing on a profile with no plugins', async () => {
    await up();

    expect(readdirSync(userDataDir)).toEqual([]);
  });

  it('down puts the originals back and sets the folders aside', async () => {
    writeOneFilePlugins();
    await up();

    await pluginFolders.down({ userDataDir, backup });

    expect(readFileSync(plugins('approved.plugin.yaml'), 'utf8')).toBe(TEXT);
    expect(
      readFileSync(plugins('.approved', 'changed.plugin.yaml'), 'utf8'),
    ).toBe(TEXT);
    expect(existsSync(plugins('.migrated'))).toBe(false);
    expect(existsSync(plugins('approved'))).toBe(false);
    expect(
      readdirSync(plugins()).some((name) =>
        name.startsWith('approved.rolled-back-'),
      ),
    ).toBe(true);
  });
});
