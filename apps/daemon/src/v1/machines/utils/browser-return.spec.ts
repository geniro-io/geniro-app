import { once } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

import { expect, it } from 'vitest';

import { awaitBrowserReturn, type ReturnAddress } from './browser-return';

const signal = (): AbortSignal => new AbortController().signal;

async function freePort(): Promise<number> {
  const probe = createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = probe.address() as AddressInfo;
  probe.close();
  await once(probe, 'close');
  return port;
}

it.each<[ReturnAddress['host'], string]>([
  ['127.0.0.1', '127.0.0.1'],
  ['[::1]', '[::1]'],
  ['localhost', '127.0.0.1'],
  ['localhost', '[::1]'],
])('waits at %s for a browser that comes to %s', async (host, comes) => {
  const port = await freePort();
  const back = await awaitBrowserReturn({
    to: { host, port, path: '/callback' },
    signal: signal(),
  });
  const page = await fetch(`http://${comes}:${port}/callback?code=c`);
  expect(await page.text()).toContain('Signed in');
  expect((await back.returned).get('code')).toBe('c');
  back.close();
});

it('leads the browser on by an address that tells nothing, though nobody comes back', async () => {
  const back = await awaitBrowserReturn({ to: null, signal: signal() });
  const own = back.startAt('https://vendor.test/authorize?state=secret');
  expect(own).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/start\/[0-9a-f]{32}$/);
  const sent = await fetch(own, { redirect: 'manual' });
  expect(sent.headers.get('location')).toBe(
    'https://vendor.test/authorize?state=secret',
  );
  back.close();
});

it('says which port is taken, and holds none itself then', async () => {
  const other = createServer().listen(0, '::1');
  await once(other, 'listening');
  const { port } = other.address() as AddressInfo;
  const to = { host: 'localhost', port, path: '/' } as const;
  await expect(awaitBrowserReturn({ to, signal: signal() })).rejects.toThrow(
    `holds port ${port}`,
  );
  other.close();
  await once(other, 'close');
  (await awaitBrowserReturn({ to, signal: signal() })).close();
});
