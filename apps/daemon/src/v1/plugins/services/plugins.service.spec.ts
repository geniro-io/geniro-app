import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { stringify } from 'yaml';

import type { HostPluginProposal } from '../../agents/chat.types';
import { PluginProposalBroker } from '../../agents/services/plugin-proposal.broker';
import { PluginEventBus } from './plugin-events.bus';
import type { PluginRunnerService } from './plugin-runner.service';
import { PluginStoreService } from './plugin-store.service';
import { PluginsService } from './plugins.service';

const TEXT = stringify({
  name: 'Deploys',
  command: 'echo {}',
  view: [{ id: 'root', component: 'Text', text: 'hi' }],
});

function proposal(
  change: Partial<HostPluginProposal> = {},
): HostPluginProposal {
  return {
    slug: 'deploys',
    name: 'Deploys',
    text: TEXT,
    previousText: null,
    baseHash: null,
    command: 'echo {}',
    folders: [],
    refreshMinutes: 5,
    timeoutSeconds: 30,
    buttons: [],
    view: [{ id: 'root', component: 'Text', text: 'hi' }],
    sample: null,
    ...change,
  };
}

describe('PluginsService', () => {
  let root: string;
  let store: PluginStoreService;
  let forget: ReturnType<typeof vi.fn>;
  let broker: PluginProposalBroker;
  let service: PluginsService;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'geniro-plugins-service-'));
    store = new PluginStoreService({ pluginsDir: join(root, 'plugins') });
    forget = vi.fn();
    broker = new PluginProposalBroker();
    service = new PluginsService(
      store,
      { forget, lastRun: () => null } as unknown as PluginRunnerService,
      broker,
    );
    service.onModuleInit();
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('writes an approved card through the broker: file and approved copy, results forgotten', async () => {
    const outcome = await broker.write(proposal());

    expect(outcome).toEqual({
      status: 'saved',
      slug: 'deploys',
      path: store.pathOf('deploys'),
    });
    expect((await store.get('deploys'))?.state).toBe('approved');
    expect(forget).toHaveBeenCalledWith('deploys');
  });

  it('answers stale, writing nothing, when the file moved on from the hash the card read', async () => {
    await store.write('deploys', TEXT, { approve: false });

    const outcome = await broker.write(proposal({ baseHash: null }));

    expect(outcome).toMatchObject({ status: 'stale' });
    expect((await store.get('deploys'))?.state).toBe('unapproved');
  });

  it('tells the card that an approved plugin is switched off', async () => {
    const off = stringify({
      name: 'Deploys',
      enabled: false,
      command: 'echo {}',
      view: [{ id: 'root', component: 'Text', text: 'hi' }],
    });

    await expect(broker.write(proposal({ text: off }))).resolves.toMatchObject({
      status: 'saved',
      disabled: true,
    });
  });

  it('rethrows a failure that is not a refusal', async () => {
    vi.spyOn(store, 'write').mockRejectedValueOnce(new Error('disk on fire'));

    await expect(service.saveApproved(proposal())).rejects.toThrow(
      'disk on fire',
    );
  });

  it('forgets the results of a plugin it approves, re-folders or deletes', async () => {
    const stored = await store.write('deploys', TEXT, { approve: false });

    const approved = await service.approve('deploys', stored.hash);
    await service.patch('deploys', {
      folders: [root],
      baseHash: approved.hash,
    });
    await service.delete('deploys');

    expect(forget).toHaveBeenCalledTimes(3);
  });

  describe('saveFile', () => {
    it('writes the edited text without approving it, so the plugin waits for review', async () => {
      const stored = await store.write('deploys', TEXT, { approve: true });
      const edited = TEXT.replace('echo {}', 'echo []');

      const saved = await service.saveFile('deploys', edited, stored.hash);

      expect(saved.state).toBe('changed');
      expect(saved.command).toBe('echo []');
      const after = await store.get('deploys');
      expect(after?.text).toBe(edited);
      expect(after?.approvedText).toBe(TEXT);
      expect(forget).toHaveBeenCalledWith('deploys');
    });

    it('refuses text that is not a valid plugin and leaves the file as it was', async () => {
      const stored = await store.write('deploys', TEXT, { approve: true });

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
      const opened = await store.write('deploys', TEXT, { approve: true });
      const moved = TEXT.replace('Deploys', 'Deploys now');
      await store.write('deploys', moved, { approve: false });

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
      const announcing = new PluginsService(
        new PluginStoreService({ pluginsDir: join(root, 'announced') }, bus),
        { forget, lastRun: () => null } as unknown as PluginRunnerService,
        new PluginProposalBroker(),
      );
      const stored = await new PluginStoreService({
        pluginsDir: join(root, 'announced'),
      }).write('deploys', TEXT, { approve: true });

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
      const stored = await store.write('deploys', TEXT, { approve: true });

      const saved = await service.saveFile('deploys', TEXT, stored.hash);

      expect(saved.state).toBe('approved');
    });
  });

  it('says the daemon cannot write plugins when no writer is installed', async () => {
    await expect(new PluginProposalBroker().write(proposal())).resolves.toEqual(
      {
        status: 'stale',
        reason: 'this daemon cannot write plugins',
      },
    );
  });
});
