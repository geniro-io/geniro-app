import { once } from 'node:events';
import {
  createServer,
  type IncomingMessage,
  type RequestListener,
  type Server,
} from 'node:http';
import type { AddressInfo } from 'node:net';
import { text } from 'node:stream/consumers';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { GeniroClient } from './client.js';
import type { ChatFrame } from './types.js';

vi.mock('node:timers/promises', () => ({
  setTimeout: () => Promise.resolve(),
}));

let server: Server | undefined;

async function clientOf(answer: RequestListener): Promise<GeniroClient> {
  server = createServer(answer).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;
  return new GeniroClient({ url: `http://127.0.0.1:${port}`, key: 'k' });
}

const afterOf = ({ url }: IncomingMessage): number =>
  Number(new URL(url!, 'http://x').searchParams.get('after'));

afterEach(() => {
  server?.closeAllConnections();
  server?.close();
  server = undefined;
});

describe('GeniroClient.follow', () => {
  it('gives every event once over a hundred connections cut at random bytes', async () => {
    const events = Array.from({ length: 800 }, (_unused, index) => ({
      seq: index * 2 + 1,
      event: 'message',
      data: { role: 'assistant', text: `Слово ${index}` },
    }));
    const state = (status: string): string =>
      `event: state\ndata: ${JSON.stringify({ status, waiting: [] })}\n\n`;
    let seed = 7;
    const random = (below: number): number => {
      seed = (seed * 48_271) % 2_147_483_647;
      return seed % below;
    };
    let cuts = 0;
    const client = await clientOf((req, res) => {
      const left = events.filter(({ seq }) => seq > afterOf(req));
      const whole = Buffer.from(
        [
          state('completed'),
          ...left.map(
            ({ seq, event, data }) =>
              `id: ${seq}\nevent: ${event}\ndata: ${JSON.stringify(data)}\n\n`,
          ),
          state('completed'),
        ].join(''),
      );
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      if (cuts === 100) {
        res.write(whole);
        return;
      }
      cuts += 1;
      res.write(whole.subarray(0, random(700)), () => res.destroy());
    });

    const seen: ChatFrame[] = [];
    for await (const frame of client.follow('a')) {
      if (frame.event !== 'state') {
        seen.push(frame);
      } else if (frame.caughtUp) {
        break;
      }
    }

    expect(cuts).toBe(100);
    expect(seen).toEqual(events);
  });

  it('ends at once on a refusal, and when nothing ever answered', async () => {
    const refused = await clientOf((_req, res) => {
      res
        .writeHead(401)
        .end(
          JSON.stringify({ error: { code: 'UNAUTHORIZED', message: 'No' } }),
        );
    });
    await expect(refused.follow('a').next()).rejects.toMatchObject({
      status: 401,
      code: 'UNAUTHORIZED',
    });

    server!.close();
    await expect(refused.follow('a').next()).rejects.toMatchObject({
      status: 0,
      code: 'UNREACHABLE',
    });
  });

  it('leaves the loop when its signal aborts', async () => {
    const client = await clientOf((_req, res) => {
      res
        .writeHead(200)
        .write('event: state\ndata: {"status":"running","waiting":[]}\n\n');
    });
    const leaving = new AbortController();
    const seen: string[] = [];
    for await (const { event } of client.follow('a', {
      signal: leaving.signal,
    })) {
      seen.push(event);
      leaving.abort();
    }
    expect(seen).toEqual(['state']);
  });
});

describe('GeniroClient requests', () => {
  it('repeats a start whose answer was lost under the same number', async () => {
    const asked: { number: unknown; body: string }[] = [];
    const client = await clientOf((req, res) => {
      void text(req).then((body) => {
        asked.push({ number: req.headers['idempotency-key'], body });
        if (asked.length === 1) {
          res.destroy();
        } else {
          res.end('{"id":"c"}');
        }
      });
    });

    await expect(
      client.start({ agent: 'linus', message: 'Hi' }),
    ).resolves.toEqual({ id: 'c' });

    expect(asked).toHaveLength(2);
    expect(asked[1]).toEqual(asked[0]);
    expect(asked[0]!.number).toMatch(/^[\da-f-]{36}$/);
  });

  it('never repeats a stop, whose second answer would say nothing ran', async () => {
    let asked = 0;
    const client = await clientOf((_req, res) => {
      asked += 1;
      res.destroy();
    });
    await expect(client.stop('c')).rejects.toMatchObject({ status: 0 });
    expect(asked).toBe(1);
  });

  it('gives its key to nobody on the way, nor to where an answer sends it', async () => {
    expect(
      () => new GeniroClient({ url: 'http://geniro.example', key: 'k' }),
    ).toThrow(/https/);
    const client = await clientOf((_req, res) => {
      res.writeHead(302, { location: 'http://127.0.0.1:1/' }).end();
    });
    await expect(client.list()).rejects.toMatchObject({
      status: 302,
      code: 'NOT_GENIRO',
    });
  });
});
