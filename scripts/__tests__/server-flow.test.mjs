import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { promisify } from 'node:util';

import {
  REMOTE_CSRF_HEADER,
  REMOTE_ROUTE_BRIDGE,
  REMOTE_ROUTE_PAIR,
  REMOTE_SESSION_COOKIE,
} from '../../apps/ui/src/shared/remote.ts';

const REPO = join(import.meta.dirname, '..', '..');
const SERVER = join(REPO, 'apps', 'ui', 'out', 'server', 'index.js');
const DAEMON = join(REPO, 'apps', 'daemon', 'dist', 'main.js');
const TOKEN = 'synthetic-token-marker';

/** On each test, not on the suite: a suite over its limit skips `after`, and the server would outlive the run. */
const LIMIT = { timeout: 120_000 };

const run = promisify(execFile);

/** A claude that works until the file its prompt names exists, and writes down every prompt it was handed. */
const AGENT = (log) => `#!${process.execPath}
const { appendFileSync, existsSync } = require('node:fs');
const { createInterface } = require('node:readline');
const { randomUUID } = require('node:crypto');
const argv = process.argv.slice(2);
const flag = (name) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : undefined);
const session_id = flag('--resume') ?? flag('--session-id') ?? randomUUID();
const usage = { input_tokens: 0, output_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 };
const send = (message) => process.stdout.write(JSON.stringify({ session_id, ...message }) + '\\n');
const textOf = ({ content }) => (typeof content === 'string' ? content : content.map(({ text }) => text ?? '').join(''));
if (argv.includes('--version')) {
  process.stdout.write('2.1.325 (Claude Code)\\n');
} else if (argv[0] === 'auth') {
  send({ loggedIn: true, authMethod: 'stub' });
} else if (!argv.includes('--input-format')) {
  send({ type: 'result', subtype: 'success', is_error: false, result: '' });
} else {
  createInterface({ input: process.stdin }).on('line', (line) => {
    const said = JSON.parse(line);
    if (said.type === 'control_request') {
      const kind = said.request?.subtype;
      const response = kind === 'mcp_status' ? { mcpServers: [{ name: 'geniro', status: 'connected' }] } : kind === 'initialize' ? { models: [], commands: [] } : {};
      send({ type: 'control_response', response: { subtype: 'success', request_id: said.request_id, response } });
      return;
    }
    if (said.type !== 'user') return;
    const text = textOf(said.message);
    appendFileSync(${JSON.stringify(log)}, JSON.stringify(text) + '\\n');
    send({ type: 'system', subtype: 'init', cwd: process.cwd(), model: 'stub', tools: [], mcp_servers: [], permissionMode: 'default', apiKeySource: 'none', claude_code_version: '2.1.325' });
    send({ type: 'user', parent_tool_use_id: null, message: said.message, isReplay: true });
    const file = /WORK (\\S+)/.exec(text)?.[1];
    const wait = setInterval(() => {
      if (file !== undefined && !existsSync(file)) return;
      clearInterval(wait);
      send({ type: 'assistant', parent_tool_use_id: null, message: { id: 'msg_' + randomUUID(), type: 'message', role: 'assistant', model: 'stub', content: [{ type: 'text', text: 'Finished ' + file }], stop_reason: 'end_turn', stop_sequence: null, usage } });
      send({ type: 'result', subtype: 'success', is_error: false, result: 'Finished ' + file, num_turns: 1, duration_ms: 0, total_cost_usd: 0, usage, permission_denials: [] });
    }, 50);
  }).on('close', () => process.exit(0));
}
`;

async function freePort() {
  const probe = createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = probe.address();
  probe.close();
  await once(probe, 'close');
  return port;
}

/** Waits for `read` to answer something true; the test's own limit ends a wait for what never comes. */
async function until(read) {
  for (;;) {
    const answer = await read();
    if (answer) {
      return answer;
    }
    await sleep(100);
  }
}

/**
 * The server a user installs, as `pnpm build` leaves it, run by plain Node on a
 * profile, a home folder and ports of its own, with an agent that is a script.
 */
describe('Geniro without a window', () => {
  let home;
  let env;
  let port;
  let server;
  let owner;
  let phone;
  let chat;

  const geniro = async (...args) =>
    (await run(process.execPath, [SERVER, ...args], { env })).stdout;

  const start = async () => {
    server = spawn(process.execPath, [SERVER, 'serve'], {
      env,
      stdio: ['ignore', 'ignore', 'inherit'],
    });
    return until(async () => {
      assert.equal(server.exitCode, null, 'the server ended by itself');
      const status = await geniro('status', '--json').catch(() => null);
      const { identity, problem } = JSON.parse(status ?? '{}');
      return problem === null && identity;
    });
  };

  const stop = async () => {
    if (server?.exitCode === null) {
      server.kill('SIGTERM');
      await once(server, 'exit');
    }
  };

  const ask = (cookie, path, { method = 'GET', body, headers } = {}) =>
    fetch(`http://127.0.0.1:${port}${path}`, {
      method,
      headers: {
        cookie: `${REMOTE_SESSION_COOKIE}=${cookie}`,
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });

  const call = async (cookie, path, request) => {
    const response = await ask(cookie, path, request);
    const text = await response.text();
    assert.ok(response.ok, `${path} answered ${response.status}: ${text}`);
    return JSON.parse(text);
  };

  const bridge = (cookie, channel, ...args) =>
    call(cookie, REMOTE_ROUTE_BRIDGE, {
      method: 'POST',
      headers: { [REMOTE_CSRF_HEADER]: '1' },
      body: { channel, args },
    });

  const prompts = () => {
    const log = join(home, 'prompts.log');
    return existsSync(log)
      ? readFileSync(log, 'utf8')
          .trim()
          .split('\n')
          .map((line) => JSON.parse(line))
      : [];
  };
  const send = (cookie, text) =>
    call(cookie, `/v1/chats/${chat}/messages`, {
      method: 'POST',
      body: { text },
    });
  const rows = async () => (await call(owner, `/v1/chats/${chat}/items`)).items;
  const said = async (role) =>
    (await rows())
      .filter((item) => item.role === role && item.kind === 'message')
      .map(({ payload }) => payload.text);

  before(async () => {
    for (const file of [SERVER, DAEMON]) {
      assert.ok(existsSync(file), `${file} is not built: run pnpm build first`);
    }
    home = realpathSync(mkdtempSync(join(tmpdir(), 'gflow-')));
    const agent = join(home, 'claude');
    writeFileSync(agent, AGENT(join(home, 'prompts.log')));
    chmodSync(agent, 0o755);
    const cliPaths = {
      claude: agent,
      codex: '/usr/bin/false',
      'cursor-agent': '/usr/bin/false',
      grok: '/usr/bin/false',
    };
    mkdirSync(join(home, 'data'));
    writeFileSync(
      join(home, 'data', 'settings.json'),
      JSON.stringify({ cliPaths }),
    );
    mkdirSync(join(home, 'config', 'geniro'), { recursive: true });
    writeFileSync(
      join(home, 'config', 'geniro', 'server.env'),
      `CLAUDE_CODE_OAUTH_TOKEN=${TOKEN}\n`,
      { mode: 0o600 },
    );
    port = await freePort();
    env = {
      PATH: '/usr/bin:/bin',
      HOME: home,
      SHELL: '/bin/sh',
      XDG_CONFIG_HOME: join(home, 'config'),
      GENIRO_SERVER_DATA: join(home, 'data'),
      GENIRO_SERVER_PORT: String(port),
      GENIRO_PORT: String(await freePort()),
    };
  });

  after(async () => {
    await stop();
    rmSync(home, { recursive: true, force: true });
  });

  it(
    'starts, and lets in its owner over the command and a phone with a code, each with rights of its own',
    LIMIT,
    async () => {
      await start();
      owner = JSON.parse(
        await geniro('pair', '--json', '--device', 'Mac'),
      ).sessionToken;
      const code = /(\d{6})/.exec(await geniro('pair'))[1];
      const paired = await ask('', REMOTE_ROUTE_PAIR, {
        method: 'POST',
        body: { code },
      });
      phone = new RegExp(`${REMOTE_SESSION_COOKIE}=([^;]+)`).exec(
        paired.headers.get('set-cookie'),
      )[1];

      assert.equal((await ask('nobody', '/v1/chats')).status, 401);
      assert.equal((await ask(owner, '/v1/storage')).status, 200);
      assert.equal((await ask(phone, '/v1/storage')).status, 403);
      const shown = await bridge(owner, 'geniro:getRemoteAccess');
      assert.match(shown.value.pairingCode, /^\d{6}$/);
      assert.equal(
        (await bridge(phone, 'geniro:getRemoteAccess')).value.pairingCode,
        null,
      );
      const ownDevice = shown.value.devices.find((device) => device.owner);
      assert.ok(
        (await bridge(phone, 'geniro:revokeRemoteDevice', ownDevice.id))
          .refusal,
      );
      assert.equal((await ask(owner, '/v1/storage')).status, 200);
    },
  );

  it(
    'answers nobody the file with its agents’ tokens, with the home folder open in a chat',
    LIMIT,
    async () => {
      ({ id: chat } = await call(owner, '/v1/chats', {
        method: 'POST',
        body: { agentKind: 'claude', cwd: home, approval: 'auto' },
      }));
      const file = encodeURIComponent(
        join(home, 'config', 'geniro', 'server.env'),
      );
      for (const cookie of [owner, phone]) {
        const response = await ask(
          cookie,
          `/v1/chats/${chat}/file?path=${file}`,
        );
        assert.equal(response.status, 403);
        assert.doesNotMatch(await response.text(), new RegExp(TOKEN));
      }
    },
  );

  it('goes on with a turn after the last window is gone', LIMIT, async () => {
    const work = join(home, 'first');
    const socket = new WebSocket(
      `ws://127.0.0.1:${port}/ws/?EIO=4&transport=websocket`,
      { headers: { cookie: `${REMOTE_SESSION_COOKIE}=${owner}` } },
    );
    await once(socket, 'open');
    await send(owner, `WORK ${work}`);
    await until(async () => prompts().length === 1);
    socket.close();
    await once(socket, 'close');

    writeFileSync(work, '');
    await until(async () =>
      (await said('assistant')).includes(`Finished ${work}`),
    );
    assert.equal(prompts().length, 1);
  });

  it(
    'finishes a turn a restart cut off, as the same Geniro, with every message kept once',
    LIMIT,
    async () => {
      const work = join(home, 'second');
      const { geniroId } = JSON.parse(
        await geniro('status', '--json'),
      ).identity;
      await send(phone, `WORK ${work}`);
      await until(async () => prompts().length === 2);

      await stop();
      assert.equal(server.exitCode, 0);
      writeFileSync(work, '');
      assert.equal((await start()).geniroId, geniroId);

      await until(async () => prompts().length === 3);
      await until(async () => {
        const chats = await call(owner, '/v1/chats');
        return chats.find(({ id }) => id === chat).status === 'completed';
      });
      assert.deepEqual(await said('user'), [
        `WORK ${join(home, 'first')}`,
        `WORK ${work}`,
      ]);
      const answers = await said('assistant');
      assert.equal(answers[0], `Finished ${join(home, 'first')}`);
      assert.equal(answers.length, 2);
      const seqs = (await rows()).map(({ seq }) => seq);
      assert.deepEqual(
        seqs,
        [...new Set(seqs)].sort((a, b) => a - b),
      );
    },
  );
});
