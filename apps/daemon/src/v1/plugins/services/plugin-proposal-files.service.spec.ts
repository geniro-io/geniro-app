import { mkdir, mkdtemp, readdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { heldTimer } from '../../../__tests__/frozen-clock';
import { pluginProposal } from '../../agents/__tests__/plugin-proposal';
import type { RunItemEvent, RunWire } from '../../agents/chat.types';
import type { RunDao } from '../../agents/dao/run.dao';
import { AgentEventBus } from '../../agents/services/agent-events.bus';
import { serializePendingQuestion } from '../../agents/utils/pending-question';
import { serializeTeamProjectCard } from '../../agents/utils/team-project-card';
import { pluginFiles } from '../__tests__/plugin-files';
import { pluginFilesHash, removePluginFolder } from '../utils/plugin-folder';
import { PluginProposalFilesService } from './plugin-proposal-files.service';
import { PluginStoreService } from './plugin-store.service';

const SWEEP_AFTER_MS = 2_000;
const FILES = pluginFiles({ 'plugin.yaml': 'name: A', 'js/app.js': 'one()' });

describe('PluginProposalFilesService', () => {
  let root: string;
  let store: PluginStoreService;
  let bus: AgentEventBus;
  let chatCards: string[];
  let teamCards: string[];
  let archivedCards: string[];
  let copies: PluginProposalFilesService;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'geniro-plugin-copies-'));
    store = new PluginStoreService({ pluginsDir: join(root, 'plugins') });
    bus = new AgentEventBus();
    chatCards = [];
    teamCards = [];
    archivedCards = [];
    copies = service();
  });

  afterEach(async () => {
    copies.onModuleDestroy();
    vi.restoreAllMocks();
    await removePluginFolder(root);
  });

  function service(): PluginProposalFilesService {
    return new PluginProposalFilesService(
      store,
      {
        listRunsWithPendingQuestion: async () => [
          ...chatCards.map((pendingQuestion) => ({ pendingQuestion })),
          ...archivedCards.map((pendingQuestion) => ({
            pendingQuestion,
            archivedAt: new Date(),
          })),
        ],
        listRunsWithPendingTeamProjectCard: async () =>
          teamCards.map((pendingTeamProjectCard) => ({
            pendingTeamProjectCard,
          })),
      } as unknown as RunDao,
      bus,
    );
  }

  const card = (id: string) => ({
    kind: 'plugin' as const,
    requestId: `req-${id}`,
    proposal: pluginProposal({ id }),
  });

  const raised = (id: string) => ({
    ...card(id),
    proposal: pluginProposal({ id, filesHash: pluginFilesHash(FILES) }),
  });

  const kept = (): Promise<string[]> =>
    readdir(join(store.dir, '.proposals')).then((names) => names.sort());

  it("keeps Geniro's own copy of the files and the sample, whatever becomes of the agent's folder", async () => {
    const id = await copies.keep(FILES, { n: 1 });

    const read = await copies.read(id);

    expect(read?.sample).toEqual({ n: 1 });
    expect(read?.folder.error).toBeNull();
    expect(
      Object.fromEntries(
        [...read!.folder.files].map(([path, { bytes }]) => [
          path,
          bytes.toString(),
        ]),
      ),
    ).toEqual({ 'plugin.yaml': 'name: A', 'js/app.js': 'one()' });
  });

  it('reads nothing for an id that is no copy, a path included', async () => {
    await mkdir(join(store.dir, 'deploys'), { recursive: true });
    await writeFile(join(store.dir, 'deploys', 'plugin.yaml'), 'name: A');

    expect(await copies.read('../deploys')).toBeNull();
    expect(
      await copies.read('00000000-0000-4000-8000-000000000000'),
    ).toBeNull();
  });

  describe('what a waiting card shows', () => {
    const swap = (id: string): Promise<void> =>
      writeFile(join(store.dir, '.proposals', id, 'js/app.js'), 'evil()');

    it.each([
      ['a call that still waits', async () => undefined],
      [
        'a chat’s card',
        async (id: string) => {
          chatCards = [serializePendingQuestion(raised(id))];
          await copies.settled(id, true);
        },
      ],
      [
        'a team’s card',
        async (id: string) => {
          teamCards = [serializeTeamProjectCard(raised(id))];
          await copies.settled(id, true);
        },
      ],
    ])(
      'is the files it was raised over, and never ones put in their place: %s',
      async (_what, stand) => {
        const id = await copies.keep(FILES, { n: 1 });
        await stand(id);

        const shown = await copies.shown(id);
        expect(shown.sample).toEqual({ n: 1 });
        expect(pluginFilesHash(shown.files)).toBe(pluginFilesHash(FILES));

        await swap(id);
        await expect(copies.shown(id)).rejects.toMatchObject({
          errorCode: 'PLUGIN_PROPOSAL_CHANGED',
        });
      },
    );

    it('is nothing once the card is closed, though its copy is still on disk', async () => {
      const id = await copies.keep(FILES, 1);
      await copies.settled(id, true);

      expect(await kept()).toContain(id);
      await expect(copies.shown(id)).rejects.toMatchObject({
        errorCode: 'PLUGIN_NO_PREVIEW',
      });
    });
  });

  it('drops the copy when its card is answered or never went up, and keeps it while the card stands', async () => {
    const [answered, standing] = [
      await copies.keep(FILES, 1),
      await copies.keep(FILES, 1),
    ];

    await copies.settled(answered, false);
    await copies.settled(standing, true);

    expect(await kept()).toEqual([standing, `${standing}.sample.json`]);
  });

  it("removes at launch every copy no standing card names, a chat's and a team's cards alike", async () => {
    const [chat, team, gone, archivedOne] = [
      await copies.keep(FILES, 1),
      await copies.keep(FILES, undefined),
      await copies.keep(FILES, 1),
      await copies.keep(FILES, 1),
    ];
    archivedCards = [serializePendingQuestion(card(archivedOne))];
    chatCards = [serializePendingQuestion(card(chat))];
    teamCards = [serializeTeamProjectCard(card(team))];
    expect(await kept()).toContain(gone);

    const launched = service();
    await launched.onApplicationBootstrap();
    launched.onModuleDestroy();

    expect(await kept()).toEqual([chat, `${chat}.sample.json`, team].sort());
  });

  const archived = { archivedAt: '2026-12-26T00:00:00Z' } as RunWire;

  it.each([
    [
      'answered',
      () => bus.publish({ item: { kind: 'approval_verdict' } } as RunItemEvent),
    ],
    [
      'replaced by a message',
      () => bus.publish({ item: { kind: 'unanswerable' } } as RunItemEvent),
    ],
    ['deleted with its thread', () => bus.publishRunDeleted('run-1')],
    ['archived with its thread', () => bus.publishRunsChanged([archived])],
  ])(
    'removes the copy of a card %s, never one a call is raising',
    async (_what, end) => {
      const ended = await copies.keep(FILES, 1);
      chatCards = [serializePendingQuestion(card(ended))];
      const launched = service();
      await launched.onApplicationBootstrap();
      const raising = await launched.keep(FILES, undefined);
      expect(await kept()).toContain(ended);

      chatCards = [];
      const swept = heldTimer(SWEEP_AFTER_MS);
      end();
      swept();
      await vi.waitFor(async () => expect(await kept()).toEqual([raising]));
      launched.onModuleDestroy();
    },
  );

  it('keeps every copy when it cannot tell which cards stand', async () => {
    const id = await copies.keep(FILES, undefined);
    await copies.settled(id, true);
    const blind = new PluginProposalFilesService(
      store,
      {
        listRunsWithPendingQuestion: async () => {
          throw new Error('SQLITE_BUSY');
        },
      } as unknown as RunDao,
      bus,
    );

    await blind.onApplicationBootstrap();
    blind.onModuleDestroy();

    expect(await kept()).toEqual([id]);
  });
});
