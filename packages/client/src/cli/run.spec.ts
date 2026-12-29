import { once } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

import { afterEach, describe, expect, it } from 'vitest';

import { type Console, runCli } from './run.js';

const servers: ReturnType<typeof createServer>[] = [];

afterEach(() => {
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    server.close();
  }
});

describe('geniro, left with Ctrl+C', () => {
  it.each([
    [['chat', 'Hi', '--agent', 'linus'], 'POST /api/v1/chats', 'geniro list'],
    [['send', 'c', 'Hi'], 'POST /api/v1/chats/c/messages', 'geniro watch c'],
    [
      ['answer', 'c', 'q', '--allow'],
      'POST /api/v1/chats/c/answers',
      'watch c',
    ],
    [['stop', 'c'], 'POST /api/v1/chats/c/stop', 'geniro watch c'],
    [['list'], 'GET /api/v1/chats', ''],
    [['read', 'c'], 'GET /api/v1/chats/c?after=-1&limit=200', ''],
  ])(
    'is left at once while Geniro has yet to answer %j, and asks nothing more',
    async (argv, request, hint) => {
      const leaving = new AbortController();
      const asked: string[] = [];
      const server = createServer((req) => {
        asked.push(`${req.method} ${req.url}`);
        leaving.abort();
      }).listen(0, '127.0.0.1');
      servers.push(server);
      await once(server, 'listening');
      const { port } = server.address() as AddressInfo;
      let note = '';
      const io: Console = {
        out: () => undefined,
        note: (text) => (note += text),
        readKey: async () => '',
        ask: null,
        left: leaving.signal,
        logins: {
          read: async () => ({
            at: { url: `http://127.0.0.1:${port}` },
            key: 'k',
          }),
          write: async () => undefined,
          remove: async () => undefined,
        },
      };

      expect(await runCli(argv, io)).toBe(130);
      expect(asked).toEqual([request]);
      expect(note).toContain(hint);
    },
  );
});
