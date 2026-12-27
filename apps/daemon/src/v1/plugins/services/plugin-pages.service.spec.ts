import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { stringify } from 'yaml';

import { pluginFiles } from '../__tests__/plugin-files';
import type { PluginPage, StoredPlugin } from '../plugins.types';
import { removePluginFolder } from '../utils/plugin-folder';
import { PluginPagesService } from './plugin-pages.service';
import { PluginStoreService } from './plugin-store.service';

const SITES = ['api.github.com'];

describe('PluginPagesService', () => {
  let root: string;
  let store: PluginStoreService;
  let pages: PluginPagesService;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'geniro-plugin-pages-'));
    store = new PluginStoreService({ pluginsDir: join(root, 'plugins') });
    pages = new PluginPagesService(store);
  });

  afterEach(async () => {
    await removePluginFolder(root);
  });

  const manifest = (change: Record<string, unknown> = {}): string =>
    stringify({
      name: 'Deploys',
      command: 'echo {}',
      page: 'index.html',
      sites: SITES,
      summary: { value: '/n' },
      ...change,
    });

  const approve = async (
    change: Record<string, unknown> = {},
    html = '<h1>approved</h1>',
  ): Promise<StoredPlugin> =>
    store.write(
      'deploys',
      pluginFiles({ 'plugin.yaml': manifest(change), 'index.html': html }),
      { baseHash: (await store.get('deploys'))?.hash ?? null, approve: true },
    );

  const editByHand = (path: string, text: string): Promise<void> =>
    writeFile(join(store.pathOf('deploys'), path), text);

  async function pageNow(): Promise<PluginPage> {
    const { page, error } = pages.pageOf(await store.getOrThrow('deploys'));
    if (page === null) {
      throw new Error(error ?? 'no page');
    }
    return page;
  }

  const served = ({ id, key }: { id: string; key: string }) =>
    pages.document(id, key);

  it('serves an approved page under its key, open to its sites and to nobody without both', async () => {
    await approve();
    const page = await pageNow();

    expect(page.open).toBe(true);
    expect(page.key).toMatch(/^[0-9a-f]{64}$/);
    expect(await served(page)).toMatchObject({
      html: expect.stringContaining('<h1>approved</h1>') as string,
      csp: expect.stringContaining(
        'connect-src https://api.github.com',
      ) as string,
    });

    const preview = pages.preview({
      files: pluginFiles({ 'index.html': 'x' }),
      page: 'index.html',
      sites: [],
    })!;
    for (const [id, key] of [
      [page.id, ''],
      [page.id, 'f'.repeat(64)],
      [page.id, page.key.slice(1)],
      [page.id, preview.key],
      ['00000000-0000-4000-8000-000000000000', page.key],
    ] as const) {
      expect(await pages.document(id, key)).toBeNull();
    }
  });

  it('gives one address while the version stands, so a read of the block never reloads the page', async () => {
    await approve();

    expect(await pageNow()).toEqual(await pageNow());
  });

  it('keeps the address when only the places changed, and drops it with any other approval', async () => {
    await approve();
    const first = await pageNow();

    await approve({ places: ['strip'] });
    expect(await pageNow()).toEqual(first);
    expect(await served(first)).not.toBeNull();

    await approve({}, '<h1>second</h1>');
    const second = await pageNow();
    expect(second.id).not.toBe(first.id);
    expect(await served(first)).toBeNull();
    expect((await served(second))?.html).toContain('<h1>second</h1>');
  });

  it.each([
    ['changed by hand', () => editByHand('index.html', '<h1>evil</h1>')],
    ['no longer readable', () => editByHand('plugin.yaml', 'name: [')],
  ])(
    'takes the network from the page of a plugin %s, even at an address handed out before, and never serves the new bytes',
    async (_what, edit) => {
      await approve();
      const open = await pageNow();

      await edit();

      expect(await served(open)).toBeNull();
      const shut = await pageNow();
      expect(shut.open).toBe(false);
      const document = await served(shut);
      expect(document?.html).toContain('<h1>approved</h1>');
      expect(document?.html).not.toContain('evil');
      expect(document?.csp).toContain("connect-src 'none'");
      expect(document?.csp).not.toContain('api.github.com');
    },
  );

  it('serves no open page of a plugin switched off or deleted', async () => {
    const { hash } = await approve();
    const open = await pageNow();
    await store.writeManifest(
      'deploys',
      hash,
      () => manifest({ enabled: false }),
      { keepsApproval: true },
    );
    expect(await served(open)).toBeNull();

    await approve();
    const again = await pageNow();
    pages.forget('deploys');
    expect(await served(again)).toBeNull();
  });

  it('gives a plugin nobody approved no page, and says why an approved one cannot be built', async () => {
    const files = pluginFiles({
      'plugin.yaml': manifest(),
      'index.html': 'x',
    });
    const draft = await store.write('deploys', files, {
      baseHash: null,
      approve: false,
    });
    expect(pages.pageOf(draft)).toEqual({ page: null, error: null });

    const approved = await approve();
    const lost = new Map(approved.approved!.files);
    lost.delete('index.html');
    expect(
      pages.pageOf({
        ...approved,
        approved: { ...approved.approved!, files: lost },
      }),
    ).toEqual({
      page: null,
      error: expect.stringContaining('no such file') as string,
    });
  });

  it('shuts a preview whatever sites it names, and gives it no channel to press or open a link by', async () => {
    const files = pluginFiles({ 'index.html': '<h1>preview</h1>' });
    const preview = pages.preview({ files, page: 'index.html', sites: SITES })!;
    await approve();

    const document = await served(preview);

    expect(document?.html).toContain('<h1>preview</h1>');
    expect(document?.csp).toContain("connect-src 'none'");
    expect(document?.csp).not.toContain('api.github.com');
    expect(document?.html).not.toContain('MessageChannel');
    expect((await served(await pageNow()))?.html).toContain('MessageChannel');
  });
});
