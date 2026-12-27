import { mkdtemp, readdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { stringify } from 'yaml';

import { pluginProposal } from '../../agents/__tests__/plugin-proposal';
import type { HostPluginProposal } from '../../agents/chat.types';
import type { RunDao } from '../../agents/dao/run.dao';
import { AgentEventBus } from '../../agents/services/agent-events.bus';
import { PluginProposalBroker } from '../../agents/services/plugin-proposal.broker';
import { pluginFiles } from '../__tests__/plugin-files';
import { type PluginsWorld, pluginsWorld } from '../__tests__/plugins-world';
import type { StoredPlugin } from '../plugins.types';
import {
  type PluginFiles,
  pluginFilesHash,
  removePluginFolder,
} from '../utils/plugin-folder';
import { PluginEventBus } from './plugin-events.bus';
import { PluginPagesService } from './plugin-pages.service';
import { PluginProposalFilesService } from './plugin-proposal-files.service';
import type { PluginRunnerService } from './plugin-runner.service';
import type { PluginStepsService } from './plugin-steps.service';
import { PluginStoreService } from './plugin-store.service';
import { PluginsService } from './plugins.service';

const TEXT = stringify({
  name: 'Deploys',
  command: 'echo {}',
  view: [{ id: 'root', component: 'Text', text: 'hi' }],
});

const PAGE_FILES = pluginFiles({
  'plugin.yaml': stringify({
    name: 'Deploys',
    command: 'echo {}',
    page: 'index.html',
    sites: ['api.github.com', '*.example.org'],
    summary: { value: '/n' },
  }),
  'index.html': '<h1>one</h1>',
});

describe('PluginsService', () => {
  let root: string;
  let store: PluginStoreService;
  let forget: ReturnType<typeof vi.fn>;
  let broker: PluginProposalBroker;
  let copies: PluginProposalFilesService;
  let pages: PluginPagesService;
  let service: PluginsService;
  let world: PluginsWorld;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'geniro-plugins-service-'));
    store = new PluginStoreService({ pluginsDir: join(root, 'plugins') });
    world = await pluginsWorld(root);
    forget = vi.fn();
    broker = new PluginProposalBroker();
    service = serviceOver(store, broker);
    service.onModuleInit();
  });

  afterEach(async () => {
    await world.close();
    await removePluginFolder(root);
  });

  function serviceOver(
    over: PluginStoreService,
    cards = new PluginProposalBroker(),
  ): PluginsService {
    copies = new PluginProposalFilesService(
      over,
      {
        listRunsWithPendingQuestion: async () => [],
        listRunsWithPendingTeamProjectCard: async () => [],
      } as unknown as RunDao,
      new AgentEventBus(),
    );
    pages = new PluginPagesService(over);
    return new PluginsService(
      over,
      { forget, lastRun: () => null } as unknown as PluginRunnerService,
      cards,
      copies,
      pages,
      { look: async () => null } as unknown as PluginStepsService,
      world.installs,
      world.db.records,
    );
  }

  /** A waiting card over `files`, its copy kept as `save_plugin` keeps it. */
  async function proposal(
    files: PluginFiles | string = TEXT,
    change: Partial<HostPluginProposal> = {},
  ): Promise<HostPluginProposal & { id: string }> {
    const held = typeof files === 'string' ? pluginFiles(files) : files;
    const id = await copies.keep(held, { n: 1 });
    return {
      ...pluginProposal({
        slug: 'deploys',
        filesHash: pluginFilesHash(held),
        ...change,
      }),
      id,
    };
  }

  const save = async (
    text: string,
    { approve = false } = {},
  ): Promise<StoredPlugin> =>
    store.write('deploys', pluginFiles(text), {
      baseHash: (await store.get('deploys'))?.hash ?? null,
      approve,
    });

  const waitingCopies = (): Promise<string[]> =>
    readdir(join(store.dir, '.proposals'));

  it('writes an approved card through the broker: files, approved copy and sample, results forgotten, its own copy gone', async () => {
    const outcome = await broker.write(await proposal());

    expect(outcome).toEqual({
      status: 'saved',
      slug: 'deploys',
      path: store.pathOf('deploys'),
    });
    const saved = await store.getOrThrow('deploys');
    expect(saved.state).toBe('approved');
    expect(await store.sampleOf('deploys', saved.hash)).toEqual({ n: 1 });
    expect(forget).toHaveBeenCalledWith('deploys');
    expect(await waitingCopies()).toEqual([]);
  });

  it('answers stale, writing nothing, when the file moved on from the hash the card read', async () => {
    await save(TEXT);

    const outcome = await broker.write(
      await proposal(TEXT, { baseHash: null }),
    );

    expect(outcome).toMatchObject({ status: 'stale' });
    expect((await store.get('deploys'))?.state).toBe('unapproved');
  });

  it('writes nothing over a copy that is not the one the card showed, that is gone, or of a card from before folders', async () => {
    const shown = await proposal();
    await writeFile(
      join(store.dir, '.proposals', shown.id, 'plugin.yaml'),
      TEXT.replace('echo {}', 'echo evil'),
    );
    const gone = await proposal();
    await copies.remove(gone.id);

    const before = pluginProposal({
      slug: 'deploys',
      id: null,
      filesHash: null,
      text: TEXT,
    });

    for (const [card, why] of [
      [shown, 'Its files changed after the card was raised.'],
      [gone, 'Its files are gone.'],
      [before, 'Its files are gone.'],
    ] as const) {
      expect(await broker.write(card)).toEqual({
        status: 'stale',
        reason: `${why} Ask the agent to propose this plugin again`,
      });
    }
    expect(await store.list()).toEqual([]);
  });

  it('tells the card that an approved plugin is switched off', async () => {
    const off = stringify({
      name: 'Deploys',
      enabled: false,
      command: 'echo {}',
      view: [{ id: 'root', component: 'Text', text: 'hi' }],
    });

    await expect(broker.write(await proposal(off))).resolves.toMatchObject({
      status: 'saved',
      disabled: true,
    });
  });

  it('rethrows a failure that is not a refusal', async () => {
    vi.spyOn(store, 'write').mockRejectedValueOnce(new Error('disk on fire'));

    await expect(service.saveApproved(await proposal())).rejects.toThrow(
      'disk on fire',
    );
  });

  it('forgets the results of a plugin it approves, re-folders or deletes', async () => {
    const stored = await save(TEXT);

    const approved = await service.approve('deploys', stored.hash);
    await service.patch('deploys', {
      folders: [root],
      baseHash: approved.hash,
    });
    await service.delete('deploys');

    expect(forget).toHaveBeenCalledTimes(3);
  });

  it('forgets nothing when only the places change, and keeps the plugin approved', async () => {
    const stored = await store.write('deploys', PAGE_FILES, {
      baseHash: null,
      approve: true,
    });

    const patched = await service.patch('deploys', {
      places: ['strip'],
      baseHash: stored.hash,
    });

    expect(patched).toMatchObject({ state: 'approved', places: ['strip'] });
    expect(forget).not.toHaveBeenCalled();
  });

  it('serves no page of a plugin it deleted', async () => {
    const stored = await store.write('deploys', PAGE_FILES, {
      baseHash: null,
      approve: true,
    });
    const { id, key } = pages.pageOf(stored).page!;
    expect(await pages.document(id, key)).not.toBeNull();

    await service.delete('deploys');

    expect(await pages.document(id, key)).toBeNull();
  });

  describe('admits', () => {
    const asked = () =>
      Promise.all([
        service.admits('api.github.com', 443),
        service.admits('a.example.org', 443),
      ]);

    it('lets a page reach the sites of an approved plugin alone, from the moment it is approved', async () => {
      const draft = await store.write('deploys', PAGE_FILES, {
        baseHash: null,
        approve: false,
      });
      expect(await asked()).toEqual([false, false]);

      await service.approve('deploys', draft.hash);

      expect(await asked()).toEqual([true, true]);
      expect(await service.admits('api.github.com', 80)).toBe(false);
      expect(await service.admits('example.com', 443)).toBe(false);
    });

    it('stops at once when the plugin is changed by hand, switched off or deleted', async () => {
      const stored = await store.write('deploys', PAGE_FILES, {
        baseHash: null,
        approve: true,
      });
      await writeFile(join(store.pathOf('deploys'), 'index.html'), 'edited');
      expect(await asked()).toEqual([false, false]);

      await writeFile(
        join(store.pathOf('deploys'), 'index.html'),
        '<h1>one</h1>',
      );
      expect(await asked()).toEqual([true, true]);
      await service.patch('deploys', { enabled: false, baseHash: stored.hash });
      expect(await asked()).toEqual([false, false]);

      await service.delete('deploys');
      expect(await asked()).toEqual([false, false]);
    });
  });

  describe('what a review shows', () => {
    it('sets the live folder against the approved copy, file by file and site by site', async () => {
      await store.write('deploys', PAGE_FILES, {
        baseHash: null,
        approve: true,
        sample: { n: 1 },
      });
      await writeFile(join(store.pathOf('deploys'), 'index.html'), 'two');

      expect(await service.detail('deploys')).toMatchObject({
        state: 'changed',
        hasPage: true,
        hasSample: true,
        sites: [
          { site: 'api.github.com', isNew: false },
          { site: '*.example.org', isNew: false },
        ],
        files: [
          { path: 'index.html', change: 'changed' },
          { path: 'plugin.yaml', change: 'unchanged' },
        ],
      });
      expect(await service.file('deploys', 'index.html')).toMatchObject({
        text: 'two',
        approvedText: '<h1>one</h1>',
      });
      await expect(
        service.file('deploys', '../../settings.json'),
      ).rejects.toMatchObject({ errorCode: 'PLUGIN_NO_FILE' });
    });

    it('neither shows nor saves files put in place of the ones the card was raised over', async () => {
      const card = await proposal(PAGE_FILES);
      await writeFile(
        join(store.dir, '.proposals', card.id, 'index.html'),
        'swapped',
      );

      await expect(
        service.proposalFile(card.id, 'deploys', 'index.html'),
      ).rejects.toMatchObject({ errorCode: 'PLUGIN_PROPOSAL_CHANGED' });
      expect(await service.saveApproved(card)).toMatchObject({
        status: 'stale',
      });
      expect(await store.get('deploys')).toBeNull();
    });

    it("gives a waiting card's file beside the approved one, and none once the card is closed", async () => {
      await store.write('deploys', PAGE_FILES, {
        baseHash: null,
        approve: true,
      });
      const card = await proposal(
        new Map([...PAGE_FILES, ...pluginFiles({ 'index.html': 'new' })]),
      );

      expect(
        await service.proposalFile(card.id, 'deploys', 'index.html'),
      ).toMatchObject({ text: 'new', approvedText: '<h1>one</h1>' });
      await copies.remove(card.id);
      await expect(
        service.proposalFile(card.id, 'deploys', 'index.html'),
      ).rejects.toMatchObject({ errorCode: 'PLUGIN_NO_PREVIEW' });
    });
  });

  describe('saveFile', () => {
    it('writes the edited text without approving it, so the plugin waits for review', async () => {
      const stored = await save(TEXT, { approve: true });
      const edited = TEXT.replace('echo {}', 'echo []');

      const saved = await service.saveFile('deploys', edited, stored.hash);

      expect(saved.state).toBe('changed');
      expect(saved.command).toBe('echo []');
      const after = await store.get('deploys');
      expect(after?.text).toBe(edited);
      expect(after?.approved?.text).toBe(TEXT);
    });

    it('refuses text that is not a valid plugin and leaves the file as it was', async () => {
      const stored = await save(TEXT, { approve: true });

      await expect(
        service.saveFile('deploys', 'name: [unclosed', stored.hash),
      ).rejects.toMatchObject({ errorCode: 'PLUGIN_INVALID' });
      await expect(
        service.saveFile(
          'deploys',
          stringify({ name: 'No command' }),
          stored.hash,
        ),
      ).rejects.toMatchObject({ errorCode: 'PLUGIN_INVALID' });

      expect((await store.get('deploys'))?.text).toBe(TEXT);
      expect((await store.get('deploys'))?.state).toBe('approved');
    });

    it('refuses a save over a file that changed on disk since it was opened', async () => {
      const opened = await save(TEXT, { approve: true });
      const moved = TEXT.replace('Deploys', 'Deploys now');
      await save(moved);

      await expect(
        service.saveFile(
          'deploys',
          TEXT.replace('echo {}', 'echo []'),
          opened.hash,
        ),
      ).rejects.toMatchObject({ errorCode: 'PLUGIN_CHANGED' });
      expect((await store.get('deploys'))?.text).toBe(moved);
    });

    it('refuses a plugin that does not exist instead of creating its file', async () => {
      await expect(
        service.saveFile('ghost', TEXT, 'abc'),
      ).rejects.toMatchObject({ errorCode: 'PLUGIN_NOT_FOUND' });
      expect(await store.get('ghost')).toBeNull();
    });

    it('announces the saved file, so open chats and Settings read it again, and announces nothing for a refused one', async () => {
      const bus = new PluginEventBus();
      const events: unknown[] = [];
      bus.allChanges().subscribe((event) => events.push(event));
      const announcing = serviceOver(
        new PluginStoreService({ pluginsDir: join(root, 'announced') }, bus),
      );
      const stored = await new PluginStoreService({
        pluginsDir: join(root, 'announced'),
      }).write('deploys', pluginFiles(TEXT), { baseHash: null, approve: true });

      await expect(
        announcing.saveFile('deploys', 'name: [unclosed', stored.hash),
      ).rejects.toMatchObject({ errorCode: 'PLUGIN_INVALID' });
      expect(events).toEqual([]);

      await announcing.saveFile(
        'deploys',
        TEXT.replace('echo {}', 'echo []'),
        stored.hash,
      );
      expect(events).toEqual([{ slug: 'deploys' }]);
    });

    it('keeps a plugin approved when the saved text is the approved text', async () => {
      const stored = await save(TEXT, { approve: true });

      const saved = await service.saveFile('deploys', TEXT, stored.hash);

      expect(saved.state).toBe('approved');
    });
  });

  it('says the daemon cannot write plugins when no writer is installed', async () => {
    await expect(
      new PluginProposalBroker().write(await proposal()),
    ).resolves.toEqual({
      status: 'stale',
      reason: 'this daemon cannot write plugins',
    });
  });
});
