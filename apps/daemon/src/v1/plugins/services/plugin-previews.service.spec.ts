import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { stringify } from 'yaml';

import type { RunDao } from '../../agents/dao/run.dao';
import { AgentEventBus } from '../../agents/services/agent-events.bus';
import type { BrowserOutcome } from '../../browser/browser.types';
import type { BrowserBridgeService } from '../../browser/services/browser-bridge.service';
import { pluginFiles } from '../__tests__/plugin-files';
import { type PluginFiles, removePluginFolder } from '../utils/plugin-folder';
import { PluginPagesService } from './plugin-pages.service';
import { PluginPreviewsService } from './plugin-previews.service';
import { PluginProposalFilesService } from './plugin-proposal-files.service';
import { PluginStoreService } from './plugin-store.service';

const files = (html = '<h1>one</h1>'): PluginFiles =>
  pluginFiles({
    'plugin.yaml': stringify({
      name: 'Deploys',
      command: 'echo {}',
      page: 'index.html',
      sites: ['api.github.com'],
    }),
    'index.html': html,
  });

describe('PluginPreviewsService', () => {
  let root: string;
  let store: PluginStoreService;
  let copies: PluginProposalFilesService;
  let pages: PluginPagesService;
  let request: ReturnType<typeof vi.fn>;
  let previews: PluginPreviewsService;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'geniro-plugin-previews-'));
    store = new PluginStoreService({ pluginsDir: join(root, 'plugins') });
    copies = new PluginProposalFilesService(
      store,
      {
        listRunsWithPendingQuestion: async () => [],
        listRunsWithPendingTeamProjectCard: async () => [],
      } as unknown as RunDao,
      new AgentEventBus(),
    );
    pages = new PluginPagesService(store);
    request = vi.fn(async (): Promise<BrowserOutcome> => ({
      status: 'done',
      text: '',
      png: 'UE5H',
      pictureHeight: 480,
    }));
    previews = new PluginPreviewsService(store, copies, pages, {
      request,
    } as unknown as BrowserBridgeService);
  });

  afterEach(async () => {
    await removePluginFolder(root);
  });

  it("draws a card's own copy on its sample with no network, at one address for the Mac", async () => {
    const id = await copies.keep(files(), { n: 1 });

    const preview = await previews.ofProposal(id, false);

    expect(preview.sample).toEqual({ n: 1 });
    const document = await pages.document(preview.id, preview.key!);
    expect(document?.html).toContain('<h1>one</h1>');
    expect(document?.csp).toContain("connect-src 'none'");
    expect(await previews.ofProposal(id, false)).toEqual(preview);
  });

  it('draws no page out of files put in place of the ones the card was raised over', async () => {
    const id = await copies.keep(files(), { n: 1 });
    await writeFile(
      join(store.dir, '.proposals', id, 'index.html'),
      '<h1>swapped</h1>',
    );

    await expect(previews.ofProposal(id, false)).rejects.toMatchObject({
      errorCode: 'PLUGIN_PROPOSAL_CHANGED',
    });
  });

  it('draws a review from the live folder on the sample the approved version was given', async () => {
    await store.write('deploys', files(), {
      baseHash: null,
      approve: true,
      sample: { n: 1 },
    });
    await writeFile(join(store.pathOf('deploys'), 'index.html'), 'edited');

    const preview = await previews.ofPlugin('deploys', false);

    expect(preview.sample).toEqual({ n: 1 });
    expect((await pages.document(preview.id, preview.key!))?.html).toContain(
      'edited',
    );
  });

  it('has none for a closed card, a folder with no sample or a plugin with a view', async () => {
    await store.write('byhand', files(), { baseHash: null, approve: false });
    const view = await copies.keep(
      pluginFiles(
        stringify({
          name: 'A',
          command: 'echo {}',
          view: [{ id: 'root', component: 'Text', text: 'hi' }],
        }),
      ),
      { n: 1 },
    );

    for (const ask of [
      () => previews.ofProposal('00000000-0000-4000-8000-000000000000', false),
      () => previews.ofPlugin('byhand', false),
      () => previews.ofProposal(view, false),
    ]) {
      await expect(ask()).rejects.toMatchObject({
        errorCode: 'PLUGIN_NO_PREVIEW',
      });
    }
  });

  describe('on a paired device', () => {
    it('never tells the key of the page, whichever side asked first', async () => {
      const id = await copies.keep(files(), { n: 1 });

      const first = await previews.ofProposal(id, true);
      const mac = await previews.ofProposal(id, false);
      const later = await previews.ofProposal(id, true);

      expect([first.key, later.key]).toEqual([null, null]);
      expect(JSON.stringify([first, later])).not.toContain(mac.key!);
      expect(first).toEqual({ id: mac.id, key: null, sample: { n: 1 } });
    });

    it('gets a picture the Mac window draws at its width and theme, asked for once', async () => {
      const id = await copies.keep(files(), { n: 1 });
      const preview = await previews.ofProposal(id, true);
      const { key } = await previews.ofProposal(id, false);
      const wanted = { width: 366, theme: 'dark' };

      const picture = await previews.picture(preview.id, wanted);

      expect(picture).toEqual({ png: 'UE5H', height: 480 });
      expect(request.mock.calls[0]).toEqual([
        expect.objectContaining({
          op: {
            kind: 'pluginPicture',
            src: `/v1/plugin-pages/${preview.id}?key=${key}`,
            ...wanted,
            sample: { n: 1 },
          },
        }),
      ]);
      expect(await previews.picture(preview.id, wanted)).toEqual(picture);
      expect(request).toHaveBeenCalledTimes(1);
      await previews.picture(preview.id, { ...wanted, theme: 'light' });
      expect(request).toHaveBeenCalledTimes(2);
    });

    it('gets a picture of its own card when another holds the same files with other sample data', async () => {
      const [first, second] = [
        await copies.keep(files(), { n: 1 }),
        await copies.keep(files(), { n: 2 }),
      ];
      const wanted = { width: 366, theme: 'dark' };

      for (const id of [first, second]) {
        await previews.picture(
          (await previews.ofProposal(id, true)).id,
          wanted,
        );
      }

      expect(
        request.mock.calls.map(
          ([{ op }]) => (op as { sample: unknown }).sample,
        ),
      ).toEqual([{ n: 1 }, { n: 2 }]);
    });

    it('is told there is no picture when the window made none, and may ask again', async () => {
      const id = await copies.keep(files(), { n: 1 });
      const preview = await previews.ofProposal(id, true);
      const wanted = { width: 366, theme: 'dark' };
      request.mockResolvedValueOnce({ status: 'failed', reason: 'no window' });

      await expect(previews.picture(preview.id, wanted)).rejects.toMatchObject({
        errorCode: 'PLUGIN_NO_PICTURE',
      });
      await expect(previews.picture(preview.id, wanted)).resolves.toMatchObject(
        { png: 'UE5H' },
      );
      await expect(previews.picture('gone', wanted)).rejects.toMatchObject({
        errorCode: 'PLUGIN_NO_PREVIEW',
      });
    });
  });
});
