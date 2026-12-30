import { randomUUID } from 'node:crypto';

import { expect, it } from 'vitest';

import type { AppSettingsValues } from '../../app-settings/app-settings.types';
import {
  chatThere,
  type Geniro,
  geniro,
  inStep,
} from '../__tests__/mac-and-server';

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

it('gives nothing before the app has said what is set', async () => {
  const [mac, server] = [await geniro(), await geniro()];

  expect(await inStep(mac.appSettingsPart, server.appSettingsPart, HOME)).toBe(
    0,
  );
});
