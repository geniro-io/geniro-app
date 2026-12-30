import { once } from 'node:events';
import { createServer, get, type Server } from 'node:http';
import { type AddressInfo, connect } from 'node:net';

import { afterEach, expect, it } from 'vitest';

import { BrowserProxies } from './browser-proxies';

const servers: Server[] = [];
let proxies: BrowserProxies | null = null;

afterEach(async () => {
  await proxies?.close();
  servers.splice(0).forEach((server) => server.close());
});

async function serving(words: string): Promise<number> {
  const server = createServer((_req, res) => res.end(words));
  servers.push(server);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return (server.address() as AddressInfo).port;
}

const read = (port: number, address: string): Promise<string> =>
  new Promise((resolve, reject) => {
    get({ host: '127.0.0.1', port, path: address, agent: false }, (res) => {
      let body = '';
      res.on('data', (chunk: Buffer) => (body += chunk.toString()));
      res.on('end', () => resolve(body));
    }).on('error', reject);
  });

it('leads the localhost of each chat to the computer the chat works on', async () => {
  const ports: Record<string, number> = {
    box: await serving('box'),
    den: await serving('den'),
  };
  const mac = await serving('this Mac');
  proxies = new BrowserProxies({
    machineOf: async (runId) =>
      runId === 'mine' ? null : runId.split('-')[0]!,
    dial: (machineId) => connect(ports[machineId]!, '127.0.0.1'),
  });
  const said = async (runId: string): Promise<string> =>
    read((await proxies!.of(runId)).port, `http://localhost:${mac}/`);

  expect(await said('mine')).toBe('this Mac');
  expect(await said('box-1')).toBe('box');
  expect(await said('den-1')).toBe('den');
  expect((await proxies.of('box-2')).port).toBe(
    (await proxies.of('box-1')).port,
  );
});

it('opens no way out while nobody can say where the chat works', async () => {
  proxies = new BrowserProxies({
    machineOf: () => Promise.reject(new Error('Geniro is still starting.')),
    dial: () => {
      throw new Error('nothing is dialled');
    },
  });

  await expect(proxies.of('any')).rejects.toThrow('still starting');
});
