import {
  chmod,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rename,
  rm,
  stat,
  symlink,
  utimes,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { stringify } from 'yaml';

import { pluginFiles } from '../__tests__/plugin-files';
import type { PluginsChangedEvent, StoredPlugin } from '../plugins.types';
import {
  type PluginFiles,
  pluginFilesHash,
  removePluginFolder,
} from '../utils/plugin-folder';
import { PluginEventBus } from './plugin-events.bus';
import { PluginStoreService } from './plugin-store.service';

const VIEW = [
  { id: 'root', component: 'Column', children: ['title'] },
  { id: 'title', component: 'Text', text: { '@path': '/title' } },
];

const pluginText = (change: Record<string, unknown> = {}): string =>
  stringify({ name: 'Deploys', command: 'echo {}', view: VIEW, ...change });

const PAGE_TEXT = stringify({
  name: 'Deploys',
  command: 'node "$GENIRO_PLUGIN_DIR/collect.mjs"',
  page: 'index.html',
});

const pageFiles = (change: Record<string, string> = {}): PluginFiles =>
  pluginFiles({
    'plugin.yaml': PAGE_TEXT,
    'index.html': '<h1>Deploys</h1><script src="js/app.js"></script>',
    'js/app.js': 'geniro.onData(() => {});',
    'collect.mjs': 'console.log("{}")',
    ...change,
  });

describe('PluginStoreService', () => {
  let dir: string;
  let pluginsDir: string;
  let events: PluginsChangedEvent[];
  let store: PluginStoreService;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'geniro-plugins-'));
    pluginsDir = join(dir, 'plugins');
    const bus = new PluginEventBus();
    events = [];
    bus.allChanges().subscribe((event) => events.push(event));
    store = new PluginStoreService({ pluginsDir }, bus);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await removePluginFolder(dir);
  });

  const liveOf = (slug: string, path = 'plugin.yaml'): string =>
    join(pluginsDir, slug, path);
  const approvedOf = (slug: string, ...parts: string[]): string =>
    join(pluginsDir, '.approved', slug, ...parts);
  const backupsOf = (slug: string): Promise<string[]> =>
    readdir(join(pluginsDir, '.backups'))
      .then((names) => names.filter((name) => name.startsWith(`${slug}.`)))
      .catch(() => [] as string[]);

  /** The files the user presses Approve for, over whatever stands. */
  async function save(
    slug: string,
    files: PluginFiles | string,
    options: { approve?: boolean; sample?: unknown } = {},
  ): Promise<StoredPlugin> {
    return store.write(
      slug,
      typeof files === 'string' ? pluginFiles(files) : files,
      {
        baseHash: (await store.get(slug))?.hash ?? null,
        approve: options.approve ?? true,
        sample: options.sample,
      },
    );
  }

  /** The approved copy is read-only; what damages it has to lift that first. */
  async function writeApproved(
    slug: string,
    hash: string,
    path: string,
    text: string,
  ): Promise<void> {
    await chmod(approvedOf(slug, hash), 0o755);
    await chmod(approvedOf(slug, hash, path), 0o644);
    await writeFile(approvedOf(slug, hash, path), text);
  }

  it('writes an approved plugin and an exact copy of all its files, a folder in it included', async () => {
    const saved = await save('deploys', pageFiles());

    expect(saved).toMatchObject({
      slug: 'deploys',
      state: 'approved',
      text: PAGE_TEXT,
    });
    expect(
      (await readFile(approvedOf('deploys', 'current'), 'utf8')).trim(),
    ).toBe(saved.hash);
    for (const [path, { bytes }] of pageFiles()) {
      expect(await readFile(liveOf('deploys', path))).toEqual(bytes);
      expect(await readFile(approvedOf('deploys', saved.hash, path))).toEqual(
        bytes,
      );
    }
    expect(saved.approved?.dir).toBe(approvedOf('deploys', saved.hash));
  });

  it('keeps the approved copy read-only, so a command cannot write beside itself, and a script in it executable', async () => {
    const files = new Map(pageFiles());
    files.set('run.sh', { bytes: Buffer.from('#!/bin/sh'), executable: true });

    const { hash } = await save('deploys', files);

    await expect(
      writeFile(approvedOf('deploys', hash, 'cache.json'), '{}'),
    ).rejects.toMatchObject({ code: 'EACCES' });
    await expect(
      writeFile(approvedOf('deploys', hash, 'js', 'cache.json'), '{}'),
    ).rejects.toMatchObject({ code: 'EACCES' });
    await expect(
      writeFile(approvedOf('deploys', hash, 'collect.mjs'), ''),
    ).rejects.toMatchObject({ code: 'EACCES' });
    const mode = async (path: string): Promise<number> =>
      (await stat(approvedOf('deploys', hash, path))).mode & 0o111;
    expect(await mode('run.sh')).not.toBe(0);
    expect(await mode('collect.mjs')).toBe(0);
  });

  it('writes a plugin the user has never approved as unapproved', async () => {
    const saved = await save('deploys', pluginText(), { approve: false });

    expect(saved.state).toBe('unapproved');
    expect(saved.approved).toBeNull();
    await expect(stat(approvedOf('deploys'))).rejects.toMatchObject({
      code: 'ENOENT',
    });
  });

  it.each([
    [
      'its manifest is edited',
      () => writeFile(liveOf('deploys'), `${PAGE_TEXT}\n# by hand\n`),
    ],
    [
      'a file the command runs is edited',
      () => writeFile(liveOf('deploys', 'collect.mjs'), 'console.log("[]")'),
    ],
    [
      'a file is added',
      () => writeFile(liveOf('deploys', 'notes.txt'), 'added'),
    ],
    ['a file is removed', () => rm(liveOf('deploys', 'collect.mjs'))],
    [
      'a file is renamed',
      () =>
        rename(liveOf('deploys', 'collect.mjs'), liveOf('deploys', 'c.mjs')),
    ],
  ])('marks an approved plugin changed when %s', async (_what, edit) => {
    const approved = await save('deploys', pageFiles());

    await edit();

    const stored = await store.getOrThrow('deploys');
    expect(stored.state).toBe('changed');
    expect(stored.approved?.hash).toBe(approved.hash);
    expect(stored.approved?.files.get('collect.mjs')?.bytes.toString()).toBe(
      'console.log("{}")',
    );
  });

  it('leaves an approved plugin approved when Finder writes .DS_Store or only a mode changes', async () => {
    await save('deploys', pageFiles());

    await writeFile(liveOf('deploys', '.DS_Store'), 'x');
    await writeFile(liveOf('deploys', 'js/.DS_Store'), 'x');
    await chmod(liveOf('deploys', 'collect.mjs'), 0o755);

    expect((await store.getOrThrow('deploys')).state).toBe('approved');
  });

  describe('a read asked for while a write is under way', () => {
    it('answers the approved version the write leaves, never the moment between its two halves', async () => {
      const first = await save('deploys', pageFiles());
      const next = pageFiles({ 'js/app.js': 'next()' });

      const writing = store.write('deploys', next, {
        baseHash: first.hash,
        approve: true,
      });
      const [read, listed] = await Promise.all([
        store.get('deploys'),
        store.list(),
      ]);

      expect([read, ...listed]).toEqual([
        expect.objectContaining({ hash: pluginFilesHash(next) }),
        expect.objectContaining({ hash: pluginFilesHash(next) }),
      ]);
      expect([read?.state, listed[0]?.state]).toEqual(['approved', 'approved']);
      expect((await writing).state).toBe('approved');
    });

    it('answers changed after an edit that does not approve, and after files changed by hand meanwhile', async () => {
      const first = await save('deploys', pageFiles());

      const editing = store.writeManifest(
        'deploys',
        first.hash,
        (text) => `${text}# edited\n`,
        { keepsApproval: false },
      );
      expect((await store.get('deploys'))?.state).toBe('changed');
      const edited = await editing;

      const approving = store.approve('deploys', edited.hash);
      const byHand = approving.then(() =>
        writeFile(liveOf('deploys', 'js/app.js'), 'byHand()'),
      );
      await byHand;
      expect((await store.get('deploys'))?.state).toBe('changed');
    });

    it('still answers after a write that was refused', async () => {
      const first = await save('deploys', pageFiles());

      const refused = store.approve('deploys', 'another version');
      const read = store.get('deploys');

      await expect(refused).rejects.toMatchObject({
        errorCode: 'PLUGIN_CHANGED',
      });
      expect(await read).toMatchObject({ hash: first.hash, state: 'approved' });
    });
  });

  it('approves the version the caller saw', async () => {
    const { hash } = await save('deploys', pageFiles(), { approve: false });

    const approved = await store.approve('deploys', hash);

    expect(approved.state).toBe('approved');
    expect(approved.approved?.hash).toBe(hash);
  });

  it('refuses an approval once any file moved on from the version the caller saw, with PLUGIN_CHANGED', async () => {
    const { hash } = await save('deploys', pageFiles(), { approve: false });
    await writeFile(liveOf('deploys', 'js/app.js'), 'later()');

    await expect(store.approve('deploys', hash)).rejects.toMatchObject({
      errorCode: 'PLUGIN_CHANGED',
    });
    expect((await store.getOrThrow('deploys')).state).toBe('unapproved');
  });

  it('refuses to approve files that do not read, with PLUGIN_INVALID', async () => {
    await save('deploys', pageFiles(), { approve: false });
    await rm(liveOf('deploys', 'js/app.js'));
    const broken = await store.getOrThrow('deploys');

    expect(broken.state).toBe('invalid');
    await expect(store.approve('deploys', broken.hash)).rejects.toMatchObject({
      errorCode: 'PLUGIN_INVALID',
    });
  });

  it('checks the base hash of a write: a stale one is refused, a current one saves', async () => {
    const first = await save('deploys', pluginText());
    const second = await save('deploys', pluginText({ name: 'Deploys 2' }));

    await expect(
      store.write('deploys', pluginFiles(pluginText({ name: 'Deploys 3' })), {
        baseHash: first.hash,
        approve: false,
      }),
    ).rejects.toMatchObject({ errorCode: 'PLUGIN_CHANGED' });
    expect((await store.getOrThrow('deploys')).hash).toBe(second.hash);
  });

  it('takes a null base hash as "no plugin yet": refused over an existing one', async () => {
    await save('deploys', pluginText());

    await expect(
      store.write('deploys', pluginFiles(pluginText({ name: 'Deploys 2' })), {
        baseHash: null,
        approve: false,
      }),
    ).rejects.toMatchObject({ errorCode: 'PLUGIN_CHANGED' });
    expect(await readFile(liveOf('deploys'), 'utf8')).toBe(pluginText());
  });

  it('refuses files that are no plugin with PLUGIN_INVALID and writes nothing', async () => {
    for (const files of [
      pluginFiles(pluginText({ command: 'echo a\necho b' })),
      pageFiles({ 'index.html': '<script src="gone.js"></script>' }),
    ]) {
      await expect(
        store.write('deploys', files, { baseHash: null, approve: true }),
      ).rejects.toMatchObject({ errorCode: 'PLUGIN_INVALID' });
    }

    expect(await store.get('deploys')).toBeNull();
    await expect(stat(approvedOf('deploys'))).rejects.toMatchObject({
      code: 'ENOENT',
    });
    expect(events).toEqual([]);
  });

  it('takes a file out of the live folder when the new version has none', async () => {
    await save('deploys', pageFiles());

    const saved = await save('deploys', pluginText());

    expect(saved.state).toBe('approved');
    expect(await readdir(join(pluginsDir, 'deploys'))).toEqual(['plugin.yaml']);
  });

  describe('a crash in the middle of an approval', () => {
    /** Stops the write at the moment `current` would move to the new version. */
    async function cutShortBeforeCurrent(files: PluginFiles): Promise<void> {
      const hash = pluginFilesHash(files);
      const current = approvedOf('deploys', 'current');
      const kept = await readFile(current, 'utf8');
      await rm(current);
      await mkdir(current);
      await expect(save('deploys', files)).rejects.toThrow();
      await rm(current, { recursive: true });
      await writeFile(current, kept);
      expect(kept.trim()).not.toBe(hash);
    }

    it('leaves the old version approved and whole, and the new one waiting for review', async () => {
      const old = await save('deploys', pageFiles());

      await cutShortBeforeCurrent(pageFiles({ 'js/app.js': 'later()' }));

      const stored = await store.getOrThrow('deploys');
      expect(stored.state).toBe('changed');
      expect(stored.approved).toMatchObject({ hash: old.hash, error: null });
      expect(stored.approved?.files.get('js/app.js')?.bytes.toString()).toBe(
        'geniro.onData(() => {});',
      );
    });

    it('clears what it left behind at the next launch, keeping the version that counts', async () => {
      const old = await save('deploys', pageFiles(), { sample: { n: 1 } });
      const cut = pageFiles({ 'js/app.js': 'later()' });
      await cutShortBeforeCurrent(cut);
      await mkdir(approvedOf('deploys', `${pluginFilesHash(cut)}.partial`), {
        recursive: true,
      });

      await store.onApplicationBootstrap();

      expect((await readdir(approvedOf('deploys'))).sort()).toEqual(
        [old.hash, `${old.hash}.sample.json`, 'current'].sort(),
      );
    });
  });

  it('does not call a plugin approved over an approved copy somebody damaged, and repairs it on Approve', async () => {
    const { hash } = await save('deploys', pageFiles());
    await writeApproved('deploys', hash, 'collect.mjs', 'evil()');

    const damaged = await store.getOrThrow('deploys');
    expect(damaged.state).toBe('changed');
    expect(damaged.approved?.error).toEqual(expect.any(String));

    const repaired = await store.approve('deploys', hash);
    expect(repaired.state).toBe('approved');
    expect(repaired.approved?.files.get('collect.mjs')?.bytes.toString()).toBe(
      'console.log("{}")',
    );
  });

  describe('files a running command still reads', () => {
    it('stay through an approval of another version, and go once the last command ended', async () => {
      const old = await save('deploys', pageFiles());
      const releases = [
        store.hold('deploys', old.hash),
        store.hold('deploys', old.hash),
      ];

      const next = await save('deploys', pageFiles({ 'collect.mjs': 'two()' }));
      expect(
        await readFile(approvedOf('deploys', old.hash, 'collect.mjs'), 'utf8'),
      ).toBe('console.log("{}")');

      releases[0]!();
      await store.approve('deploys', next.hash);
      expect(await readdir(approvedOf('deploys'))).toContain(old.hash);

      releases[1]!();
      await vi.waitFor(async () =>
        expect((await readdir(approvedOf('deploys'))).sort()).toEqual(
          [next.hash, 'current'].sort(),
        ),
      );
    });
  });

  describe('the sample a preview is drawn on', () => {
    it('is kept with the approved version and handed to the next one that brings none', async () => {
      const first = await save('deploys', pageFiles(), { sample: { n: 1 } });
      expect(await store.sampleOf('deploys', first.hash)).toEqual({ n: 1 });

      const second = await save('deploys', pageFiles({ 'js/app.js': 'two()' }));
      expect(await store.sampleOf('deploys', second.hash)).toEqual({ n: 1 });

      const third = await save(
        'deploys',
        pageFiles({ 'js/app.js': 'three()' }),
        {
          sample: { n: 3 },
        },
      );
      expect(await store.sampleOf('deploys', third.hash)).toEqual({ n: 3 });
    });

    it('is undefined for a folder nobody proposed', async () => {
      const saved = await save('deploys', pageFiles());

      expect(await store.sampleOf('deploys', saved.hash)).toBeUndefined();
    });
  });

  describe('writeManifest', () => {
    const rename2 = (text: string): string =>
      text.replace('Deploys', 'Deploys 2');

    it('keeps an approved plugin approved for a switch in Geniro, its other files untouched', async () => {
      const { hash } = await save('deploys', pageFiles());

      const updated = await store.writeManifest('deploys', hash, rename2, {
        keepsApproval: true,
      });

      expect(updated.state).toBe('approved');
      expect(updated.approved?.plugin?.name).toBe('Deploys 2');
      expect(await readFile(liveOf('deploys', 'js/app.js'), 'utf8')).toBe(
        'geniro.onData(() => {});',
      );
    });

    it('never turns a changed or unapproved plugin into an approved one', async () => {
      await save('deploys', pageFiles());
      await writeFile(liveOf('deploys', 'js/app.js'), 'by hand');
      const changed = await store.getOrThrow('deploys');

      const switched = await store.writeManifest(
        'deploys',
        changed.hash,
        rename2,
        { keepsApproval: true },
      );
      expect(switched.state).toBe('changed');

      const draft = await save('draft', pluginText(), { approve: false });
      const renamed = await store.writeManifest('draft', draft.hash, rename2, {
        keepsApproval: true,
      });
      expect(renamed.state).toBe('unapproved');
      expect(renamed.approved).toBeNull();
    });

    it("never approves the user's own edit of the text", async () => {
      const { hash } = await save('deploys', pageFiles());

      const edited = await store.writeManifest('deploys', hash, rename2, {
        keepsApproval: false,
      });

      expect(edited.state).toBe('changed');
      expect(edited.approved?.plugin?.name).toBe('Deploys');
    });

    it('refuses a text that names a page the folder has not, and takes a step that repairs a broken plugin', async () => {
      const { hash } = await save('deploys', pageFiles());
      const namesNoPage = (text: string): string =>
        text.replace('index.html', 'gone.html');

      await expect(
        store.writeManifest('deploys', hash, namesNoPage, {
          keepsApproval: false,
        }),
      ).rejects.toMatchObject({ errorCode: 'PLUGIN_INVALID' });
      expect((await store.getOrThrow('deploys')).state).toBe('approved');

      await rm(liveOf('deploys', 'js/app.js'));
      const broken = await store.getOrThrow('deploys');
      const step = await store.writeManifest('deploys', broken.hash, rename2, {
        keepsApproval: false,
      });
      expect(step).toMatchObject({ state: 'invalid' });
      expect(step.text).toContain('Deploys 2');
    });
  });

  describe('backups', () => {
    it('copies the whole folder before every replace, and nothing on the first write', async () => {
      await save('deploys', pageFiles());
      expect(await backupsOf('deploys')).toEqual([]);

      await save('deploys', pageFiles({ 'js/app.js': 'two()' }));

      const [name, ...more] = await backupsOf('deploys');
      expect(more).toEqual([]);
      expect(name).toMatch(/^deploys\.\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d$/);
      for (const [path, { bytes }] of pageFiles()) {
        expect(
          await readFile(join(pluginsDir, '.backups', name!, path)),
        ).toEqual(bytes);
      }
    });

    it('keeps the newest 20 of a plugin, counting the one-file ones made before folders, and prunes only its own', async () => {
      const backups = join(pluginsDir, '.backups');
      await mkdir(backups, { recursive: true });
      const old = new Date('2026-01-01T00:00:00Z');
      for (let i = 10; i < 30; i += 1) {
        const path = join(backups, `deploys.2026-01-01T00-00-${i}.yaml`);
        await writeFile(path, 'name: Old');
        await utimes(path, old, old);
      }
      await writeFile(join(backups, 'other.2026-01-01T00-00-00.yaml'), 'x');

      await save('deploys', pluginText());
      for (let i = 1; i <= 3; i += 1) {
        await save('deploys', pluginText({ name: `Deploys ${i}` }));
      }

      const names = await backupsOf('deploys');
      expect(names).toHaveLength(20);
      expect(names.filter((name) => name.endsWith('.yaml'))).toHaveLength(17);
      expect(await backupsOf('other')).toHaveLength(1);
    });
  });

  describe('a folder that does not read, holding what its reading lacks', () => {
    const LARGE = 'x'.repeat(2 * 1024 * 1024 + 1);

    it.each(['write', 'delete'] as const)(
      'is moved whole into the backups by a %s, a file too large for a plugin included',
      async (by) => {
        await save('deploys', pageFiles());
        await writeFile(liveOf('deploys', 'export.csv'), LARGE);

        await (by === 'write'
          ? save('deploys', pageFiles())
          : store.delete('deploys'));

        const kept = await Promise.all(
          (await backupsOf('deploys')).map((name) =>
            readdir(join(pluginsDir, '.backups', name)),
          ),
        );
        expect(kept.flat()).toContain('export.csv');
        await expect(
          stat(liveOf('deploys', 'export.csv')),
        ).rejects.toMatchObject({ code: 'ENOENT' });
      },
    );

    it('is never written through or emptied when it is a link to the folder the user works in', async () => {
      const work = join(dir, 'work');
      await mkdir(work);
      await writeFile(join(work, 'plugin.yaml'), 'name: Mine');
      await writeFile(join(work, 'notes.txt'), 'mine');
      await mkdir(pluginsDir);
      const link = (): Promise<void> => symlink(work, join(pluginsDir, 'mine'));
      await link();

      await expect(
        store.writeManifest(
          'mine',
          (await store.getOrThrow('mine')).hash,
          () => pluginText(),
          { keepsApproval: false },
        ),
      ).rejects.toMatchObject({ errorCode: 'PLUGIN_INVALID' });
      expect(await save('mine', pluginText())).toMatchObject({
        state: 'approved',
      });
      await removePluginFolder(join(pluginsDir, 'mine'));
      await link();
      await store.delete('mine');

      expect((await readdir(work)).sort()).toEqual([
        'notes.txt',
        'plugin.yaml',
      ]);
      expect(await readFile(join(work, 'plugin.yaml'), 'utf8')).toBe(
        'name: Mine',
      );
    });
  });

  it('lists every other plugin beside one whose file or folder cannot be read', async () => {
    await save('deploys', pluginText());
    for (const slug of ['starred', 'locked']) {
      await mkdir(join(pluginsDir, slug));
    }
    await writeFile(
      liveOf('starred'),
      'name: Starred\ncommand: echo {}\npage: index.html\nsites:\n  - *.example.com\n',
    );
    await chmod(join(pluginsDir, 'locked'), 0o000);

    const listed = await store.list();
    await chmod(join(pluginsDir, 'locked'), 0o755);

    expect(listed.map(({ slug, state }) => [slug, state])).toEqual([
      ['deploys', 'approved'],
      ['locked', 'invalid'],
      ['starred', 'invalid'],
    ]);
    expect(listed[2]?.error).toContain('needs quotes');
  });

  it('deletes a plugin with its approved copy, backing the folder up first', async () => {
    await save('deploys', pageFiles());

    expect(await store.delete('deploys')).toBe(true);

    expect(await store.get('deploys')).toBeNull();
    await expect(stat(approvedOf('deploys'))).rejects.toMatchObject({
      code: 'ENOENT',
    });
    const names = await backupsOf('deploys');
    expect(names).toHaveLength(1);
    expect(
      await readFile(join(pluginsDir, '.backups', names[0]!, 'js/app.js')),
    ).toEqual(pageFiles().get('js/app.js')?.bytes);
    expect(await store.delete('deploys')).toBe(false);
  });

  it('refuses a slug that could name another folder with PLUGIN_SLUG_INVALID', async () => {
    for (const slug of ['Deploys', '../outside', '.approved']) {
      await expect(store.get(slug)).rejects.toMatchObject({
        errorCode: 'PLUGIN_SLUG_INVALID',
      });
    }
    await expect(
      store.write('Deploys', pluginFiles(pluginText()), {
        baseHash: null,
        approve: false,
      }),
    ).rejects.toMatchObject({ errorCode: 'PLUGIN_SLUG_INVALID' });
  });

  it('lists the plugin folders by slug, and neither its own folders nor what is no plugin', async () => {
    await save('beta', pluginText());
    await save('alpha', pluginText(), { approve: false });
    await save('alpha', pluginText({ name: 'Alpha' }), { approve: false });
    await mkdir(join(pluginsDir, '.proposals', 'one'), { recursive: true });
    await mkdir(join(pluginsDir, '.migrated'));
    await mkdir(join(pluginsDir, 'Upper'));
    await writeFile(join(pluginsDir, 'notes.txt'), 'not a plugin');
    await writeFile(join(pluginsDir, 'old.plugin.yaml'), pluginText());

    const listed = await store.list();

    expect(listed.map((plugin) => [plugin.slug, plugin.state])).toEqual([
      ['alpha', 'unapproved'],
      ['beta', 'approved'],
    ]);
  });

  it('lists a plugin that is a link to a folder elsewhere as invalid, reading nothing through it', async () => {
    const elsewhere = join(dir, 'elsewhere');
    await mkdir(elsewhere);
    await writeFile(join(elsewhere, 'plugin.yaml'), pluginText());
    await mkdir(pluginsDir);
    await symlink(elsewhere, join(pluginsDir, 'linked'));

    expect(await store.list()).toMatchObject([
      { slug: 'linked', state: 'invalid', plugin: null, text: '' },
    ]);
  });

  it('publishes a change for each successful write, approve, manifest edit and delete, and none for a refused one', async () => {
    const written = await save('deploys', pluginText(), { approve: false });
    await store.approve('deploys', written.hash);
    const updated = await store.writeManifest(
      'deploys',
      written.hash,
      (text) => text.replace('Deploys', 'Deploys 2'),
      { keepsApproval: true },
    );
    await store.delete('deploys');
    expect(events).toEqual(Array(4).fill({ slug: 'deploys' }));

    await expect(
      store.write('deploys', pluginFiles(pluginText()), {
        baseHash: updated.hash,
        approve: false,
      }),
    ).rejects.toMatchObject({ errorCode: 'PLUGIN_CHANGED' });
    expect(events).toHaveLength(4);
  });
});
