import { randomUUID } from 'node:crypto';

import { expect, it } from 'vitest';

import type { ProfileIdentityService } from '../../agents/services/profile-identity.service';
import type { AppSettingsValues } from '../../app-settings/app-settings.types';
import {
  type MachineClient,
  MachineRefusal,
} from '../../machines/services/machine-client.service';
import { MachineLinks } from '../../machines/services/machine-links.service';
import { ProjectDao } from '../../projects/dao/project.dao';
import {
  chatThere,
  type Geniro,
  geniro,
  inStep,
} from '../__tests__/mac-and-server';
import { MachineSync } from '../services/machine-sync.service';

const HOME = randomUUID();

function limit(of: Geniro, agentsAtOnce: number | null): void {
  if (of.tools.picked === null) {
    of.tools.set('code');
  }
  of.appSettings.replace({
    revision: randomUUID(),
    settings: { agentsAtOnce } as AppSettingsValues,
  });
}

it('holds the chats of each Mac to the limit of agents set on that Mac, as it is moved', async () => {
  const [mac, server] = [await geniro(), await geniro()];
  limit(server, 7);
  limit(mac, 2);
  const [its, others, own] = [
    await chatThere(server, HOME),
    await chatThere(server, randomUUID()),
    randomUUID(),
  ];
  const limits = () =>
    [its, others, own].map((id) => server.appSettings.agentsAtOnceOf(id));
  let told = 0;
  server.appSettings.onValues(() => (told += 1));

  await inStep(mac.appSettingsPart, server.appSettingsPart, HOME);
  expect([limits(), told]).toEqual([[2, 7, 7], 1]);

  limit(mac, null);
  await inStep(mac.appSettingsPart, server.appSettingsPart, HOME);
  expect([limits(), told]).toEqual([[null, 7, 7], 2]);
});

it('lets nothing begin on a server that could not be told which tools are off here', async () => {
  const mac = await geniro();
  limit(mac, null);
  const links = new MachineLinks();
  const link = {
    id: 'dev',
    name: 'Dev server',
    geniroId: randomUUID(),
    state: 'ready' as const,
    silentSince: null,
    port: 48_200,
    session: 'a-session-of-its-own',
  };
  links.set({ machines: [link] });
  const sync = new MachineSync(
    mac.em,
    links,
    {
      json: () => Promise.reject(new MachineRefusal(500, 'INTERNAL', 'broke')),
    } as unknown as MachineClient,
    { ownId: async () => HOME } as unknown as ProfileIdentityService,
    new ProjectDao(mac.em),
    [mac.appSettingsPart],
  );
  await expect(sync.hold(links.open('dev')!)).rejects.toMatchObject({
    errorCode: 'MACHINE_RULES_NOT_THERE',
  });
  sync.onModuleDestroy();
});

it('keeps the limit of a Mac through a restart of the server', async () => {
  const [mac, server] = [await geniro(), await geniro()];
  limit(mac, 3);
  const its = await chatThere(server, HOME);
  await inStep(mac.appSettingsPart, server.appSettingsPart, HOME);

  await server.stores.onModuleDestroy();
  await server.stores.load();

  expect(server.appSettings.agentsAtOnceOf(its)).toBe(3);
});

it('gives the agents of each Mac Geniro’s tools the way that Mac picked, as it is picked anew', async () => {
  const [mac, server] = [await geniro(), await geniro()];
  limit(server, null);
  limit(mac, null);
  mac.tools.set('code', { files: true, shell: false });
  const its = await chatThere(server, HOME);
  await inStep(mac.appSettingsPart, server.appSettingsPart, HOME);
  expect(server.tools.modeOf(its)).toBe('code');
  expect(server.tools.bridgesOf(its)).toEqual({ files: true, shell: false });
  expect(server.tools.bridges).toMatchObject({ shell: true });

  let news = 0;
  mac.appSettingsPart.onChanged(() => (news += 1));
  mac.tools.set('classic');
  expect(news).toBe(1);
  await inStep(mac.appSettingsPart, server.appSettingsPart, HOME);
  expect(server.tools.modeOf(its)).toBe('classic');
  expect(server.tools.bridgesOf(its)).toEqual({ files: false, shell: false });
  expect(server.tools.modeOf(randomUUID())).toBe('code');
});

it('lets the agents of a Mac share pages by the switch of that Mac', async () => {
  const [mac, server] = [await geniro(), await geniro()];
  limit(mac, null);
  const its = await chatThere(server, HOME);
  let news = 0;
  mac.appSettingsPart.onChanged(() => (news += 1));
  mac.sharing.set(true);
  expect(news).toBe(1);
  await inStep(mac.appSettingsPart, server.appSettingsPart, HOME);
  expect(server.sharing.agentsMayShare(its)).toBe(true);
  expect(server.sharing.agentsMayShare(randomUUID())).toBe(false);

  mac.sharing.set(false);
  server.sharing.set(true);
  await inStep(mac.appSettingsPart, server.appSettingsPart, HOME);
  expect(server.sharing.agentsMayShare(its)).toBe(false);
});

it("has a Mac's chats drafted by that Mac's choice, without its account folder", async () => {
  const [mac, server] = [await geniro(), await geniro()];
  limit(mac, null);
  mac.suggestions.set({
    enabled: true,
    writer: 'chosen',
    chosen: {
      agent: 'claude',
      model: 'haiku',
      effort: null,
      modelParameters: {},
      configDir: '/Users/me/.claude-work',
    },
  });
  const its = await chatThere(server, HOME);
  const own = randomUUID();

  await inStep(mac.appSettingsPart, server.appSettingsPart, HOME);

  expect(server.suggestions.configFor(its)).toEqual({
    enabled: true,
    writer: 'chosen',
    chosen: {
      agent: 'claude',
      model: 'haiku',
      effort: null,
      modelParameters: {},
      configDir: null,
    },
  });
  expect(server.suggestions.configFor(own)).toEqual(server.suggestions.config);
  expect(server.suggestions.configFor(own).enabled).toBe(false);

  mac.suggestions.set({ enabled: false, writer: null, chosen: null });
  await inStep(mac.appSettingsPart, server.appSettingsPart, HOME);
  expect(server.suggestions.configFor(its).enabled).toBe(false);
});

it("fixes the pull requests of a Mac's chats only while that Mac's switch is on", async () => {
  const [mac, server] = [await geniro(), await geniro()];
  limit(mac, null);
  const its = await chatThere(server, HOME);
  const own = randomUUID();
  const followSince = '2026-01-01T00:00:00Z';
  server.pullRequests.setFixConfig({
    autoFix: true,
    offSince: null,
    followSince,
  });
  let switched = 0;
  server.pullRequests.onHomesSwitched(() => (switched += 1));
  let news = 0;
  mac.appSettingsPart.onChanged(() => (news += 1));
  const onOf = (id: string) =>
    server.pullRequests.chatFix({
      id,
      pullRequestFix: null,
      pullRequestFixAt: null,
    });

  mac.pullRequests.setFixConfig({
    autoFix: false,
    offSince: '2026-02-01T00:00:00Z',
    followSince,
  });
  expect(news).toBe(1);
  await inStep(mac.appSettingsPart, server.appSettingsPart, HOME);

  expect(onOf(its)).toEqual({ on: false, from: 'app' });
  expect(onOf(own)).toEqual({ on: true, from: 'app' });
  expect(switched).toBe(1);

  await inStep(mac.appSettingsPart, server.appSettingsPart, HOME);
  expect(switched).toBe(1);
});

it('gives nothing before the app has said what is set', async () => {
  const [mac, server] = [await geniro(), await geniro()];

  expect(await inStep(mac.appSettingsPart, server.appSettingsPart, HOME)).toBe(
    0,
  );
});
