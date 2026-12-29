import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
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

import { writeScriptedClaude } from '../../apps/daemon/src/v1/external-api/__tests__/scripted-claude.ts';
import {
  REMOTE_CSRF_HEADER,
  REMOTE_ROUTE_BRIDGE,
  REMOTE_ROUTE_PAIR,
  REMOTE_SESSION_COOKIE,
} from '../../apps/ui/src/shared/remote.ts';

const REPO = join(import.meta.dirname, '..', '..');
const SERVER = join(REPO, 'apps', 'ui', 'out', 'server', 'index.js');
const DAEMON = join(REPO, 'apps', 'daemon', 'dist', 'main.js');
const CLIENT = join(REPO, 'packages', 'client', 'dist');
const TOKEN = 'synthetic-token-marker';

/** On each test, not on the suite: a suite over its limit skips `after`, and the server would outlive the run. */
const LIMIT = { timeout: 120_000 };

const run = promisify(execFile);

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
    for (const file of [SERVER, DAEMON, CLIENT]) {
      assert.ok(existsSync(file), `${file} is not built: run pnpm build first`);
    }
    home = realpathSync(mkdtempSync(join(tmpdir(), 'gflow-')));
    const agent = join(home, 'claude');
    writeScriptedClaude(agent, join(home, 'prompts.log'));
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
        await geniro(
          'pair',
          '--json',
          '--device',
          'Mac',
          '--access',
          randomUUID(),
        ),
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

  describe('with an access key', () => {
    const UTC = 'Switch to UTC';
    let api;
    let key;
    let client;
    let GeniroClient;
    let runCli;

    const http = async (path, { body, ...init } = {}) => {
      const response = await fetch(`${api}/api/v1${path}`, {
        headers: {
          authorization: `Bearer ${key}`,
          ...(body === undefined
            ? {}
            : {
                'content-type': 'application/json',
                'idempotency-key': randomUUID(),
              }),
        },
        ...(body === undefined
          ? {}
          : { method: 'POST', body: JSON.stringify(body) }),
        ...init,
      });
      const text = await response.text();
      assert.ok(response.ok, `${path} answered ${response.status}: ${text}`);
      return JSON.parse(text);
    };

    /** The stream as any HTTP client reads it, until the turn ends or waits. */
    const httpFollow = async (id, after = -1) => {
      const response = await fetch(
        `${api}/api/v1/chats/${id}/events?after=${after}`,
        { headers: { authorization: `Bearer ${key}` } },
      );
      const events = [];
      let states = 0;
      let rest = '';
      for await (const chunk of response.body.pipeThrough(
        new TextDecoderStream(),
      )) {
        const blocks = (rest + chunk).split('\n\n');
        rest = blocks.pop();
        for (const block of blocks) {
          const [, seq, event, data] =
            /^(?:id: (\d+)\n)?event: (\w+)\ndata: (.*)$/.exec(block) ?? [];
          if (event === 'state') {
            states += 1;
            const state = JSON.parse(data);
            if (states > 1 && state.status !== 'running') {
              return { events, state };
            }
          } else if (event !== undefined) {
            events.push({ seq: Number(seq), event, data: JSON.parse(data) });
          }
        }
      }
      throw new Error('the stream ended');
    };

    const jsFollow = async (id, after) => {
      const events = [];
      for await (const frame of client.follow(id, { after })) {
        if (frame.event !== 'state') {
          events.push(frame);
        } else if (frame.caughtUp && frame.data.status !== 'running') {
          return { events, state: frame.data };
        }
      }
    };

    const cli = async (args, { typed, left, ask = null, login } = {}) => {
      let out = '';
      let note = '';
      const kept = login === undefined ? { at: { url: api }, key } : login;
      let saved = null;
      const code = await runCli(args, {
        out: (text) => (out += text),
        note: (text) => (note += text),
        readKey: async () => typed,
        ask,
        left: left ?? new AbortController().signal,
        logins: {
          read: async () => kept,
          write: async (given) => (saved = given),
          remove: async () => (saved = null),
        },
      });
      return { code, out, note, saved };
    };
    const cliJson = async (code, ...args) => {
      const done = await cli([...args, '--json']);
      assert.equal(done.code, code, done.note);
      return done.out
        .split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line));
    };

    /** The seven actions, each way in. */
    const ways = {
      http: {
        start: async (message) =>
          (
            await http('/chats', {
              body: { agent: 'linus', project: 'shelf', message },
            })
          ).id,
        until: (id, after) => httpFollow(id, after),
        read: async (id) => (await http(`/chats/${id}`)).events,
        list: async () => (await http('/chats')).chats,
        send: async (id, message) =>
          (await http(`/chats/${id}/messages`, { body: { message } })).seq,
        answer: (id, question, answer) =>
          http(`/chats/${id}/answers`, { body: { question, ...answer } }),
        stop: (id) => http(`/chats/${id}/stop`, { body: {} }),
      },
      javascript: {
        start: async (message) =>
          (await client.start({ agent: 'linus', project: 'shelf', message }))
            .id,
        until: (id, after) => jsFollow(id, after),
        read: async (id) => (await client.read(id)).events,
        list: async () => (await client.list()).chats,
        send: async (id, message) => (await client.send(id, message)).seq,
        answer: (id, question, answer) => client.answer(id, question, answer),
        stop: (id) => client.stop(id),
      },
      console: {
        start: async (message) => {
          const { code, note } = await cli([
            'chat',
            message,
            '--agent',
            'linus',
            '--project',
            'shelf',
          ]);
          assert.equal(code, 3, note);
          assert.match(note, /Keep local time or switch to UTC\?/);
          const [, id] = /geniro answer (\S+) \S+ "…"/.exec(note);
          return id;
        },
        until: async (id, after) => {
          const { state } = await httpFollow(id, after);
          const code = { waiting: 3, completed: 0 }[state.status];
          return {
            events: await cliJson(
              code,
              'watch',
              id,
              ...(after === undefined ? [] : ['--after', String(after)]),
            ),
            state,
          };
        },
        read: (id) => cliJson(0, 'read', id),
        list: () => cliJson(0, 'list'),
        send: async (id, message) => {
          const [first] = await cliJson(3, 'send', id, message);
          return first.seq - 1;
        },
        answer: (id, question, answer) =>
          cliJson(
            0,
            'answer',
            id,
            question,
            ...(answer.allow === undefined ? [answer.answer] : ['--allow']),
          ),
        stop: async (id) => (await cliJson(0, 'stop', id))[0],
      },
    };

    const scenario = async (way) => {
      const id = await way.start('ASK');
      const told = [];
      const asked = await way.until(id);
      told.push(asked);
      const [question] = asked.state.waiting;
      await way.answer(id, question.data.id, { answer: UTC });
      told.push(await way.until(id, asked.events.at(-1).seq));
      const from = await way.send(id, 'RUN npm test');
      const wanted = await way.until(id, from);
      told.push(wanted);
      const [approval] = wanted.state.waiting;
      await way.answer(id, approval.data.id, { allow: true });
      told.push(await way.until(id, wanted.events.at(-1).seq));
      const listed = (await way.list()).find((entry) => entry.id === id);
      const read = await way.read(id);
      const names = new Map(
        [question, approval].map(({ data }, index) => [
          data.id,
          `card ${index}`,
        ]),
      );
      const { createdAt: _created, ...rest } = listed;
      return JSON.parse(
        JSON.stringify(
          {
            told,
            read: read.map(({ at: _at, ...event }) => event),
            listed: { ...rest, id: 'chat' },
            stopped: await way.stop(id),
          },
          (_name, value) => names.get(value) ?? value,
        ),
      );
    };

    before(async () => {
      ({ GeniroClient } = await import(join(CLIENT, 'index.js')));
      ({ runCli } = await import(join(CLIENT, 'cli', 'run.js')));
      api = `http://127.0.0.1:${port}`;
      mkdirSync(join(home, 'shelf'));
      const project = await call(owner, '/v1/projects', {
        method: 'POST',
        body: { name: 'Shelf', folder: join(home, 'shelf') },
      });
      await call(owner, '/v1/agent-library', {
        method: 'POST',
        body: {
          agent: { name: 'Linus', agent: 'claude', approval: 'ask' },
          projectId: project.id,
        },
      });
      key = (await geniro('keys', 'create', 'CI', '--right', 'run')).trim();
      client = new GeniroClient({ url: api, key });
    });

    it(
      'gives the same chat from the console, over HTTP and from JavaScript',
      LIMIT,
      async () => {
        const [overHttp, fromJs, fromConsole] = [
          await scenario(ways.http),
          await scenario(ways.javascript),
          await scenario(ways.console),
        ];
        assert.deepEqual(fromJs, overHttp);
        assert.deepEqual(fromConsole, overHttp);
        assert.deepEqual(
          overHttp.read.map(({ event }) => event),
          [
            'message',
            'tool',
            'question',
            'answered',
            'message',
            'done',
            'message',
            'tool',
            'approval',
            'answered',
            'message',
            'done',
          ],
        );
        assert.equal(overHttp.listed.status, 'completed');
        assert.deepEqual(overHttp.stopped, { stopped: false });
      },
    );

    it('tells a script how a chat ended by the exit code', LIMIT, async () => {
      const chat = (message, ...more) =>
        cli(['chat', message, '--agent', 'linus', ...more]);

      const answered = await chat('Hello');
      assert.deepEqual([answered.code, answered.out], [0, 'You said: Hello\n']);
      assert.equal((await chat('FAIL')).code, 1);
      assert.equal((await chat('Hello', '--project', 'attic')).code, 2);
      assert.equal((await cli(['chat'])).code, 2);
      assert.equal((await chat('RUN npm test')).code, 3);
      assert.equal((await cli(['list'], { login: null })).code, 4);
      assert.equal(
        (await cli(['list'], { login: { at: { url: api }, key: 'other' } }))
          .code,
        4,
      );
      const nobody = `http://127.0.0.1:${await freePort()}`;
      assert.equal(
        (await cli(['list'], { login: { at: { url: nobody }, key } })).code,
        5,
      );

      const refused = await cli(['login', api], { typed: 'other\n' });
      assert.deepEqual([refused.code, refused.saved], [4, null]);
      const signedIn = await cli(['login', api], { typed: `${key}\n` });
      assert.deepEqual(signedIn.saved, { at: { url: api }, key });
    });

    it('asks the person at the terminal, and goes on', LIMIT, async () => {
      const { code, out } = await cli(['chat', 'ASK', '--agent', 'linus'], {
        ask: async () => UTC,
      });
      assert.equal(code, 0);
      assert.match(out, /^Heard: .*Switch to UTC/);
    });

    it('leaves the agent at work when the reader leaves', LIMIT, async () => {
      const file = join(home, 'third');
      const { id } = await client.start({
        agent: 'linus',
        message: `WORK ${file}`,
      });
      const leaving = new AbortController();
      const watching = cli(['watch', id], { left: leaving.signal });
      await until(async () => prompts().at(-1) === `WORK ${file}`);
      leaving.abort();
      const { code, note } = await watching;
      assert.equal(code, 130);
      assert.match(note, new RegExp(`geniro watch ${id}`));

      writeFileSync(file, '');
      assert.equal((await jsFollow(id)).state.status, 'completed');
    });

    it(
      'opens the seven actions and nothing else, and nothing once it is revoked',
      LIMIT,
      async () => {
        const status = async (path) =>
          (
            await fetch(`${api}${path}`, {
              headers: { authorization: `Bearer ${key}` },
            })
          ).status;
        for (const path of ['/v1/chats', '/v1/storage']) {
          assert.equal(await status(path), 401, path);
        }
        const bridged = await fetch(`${api}${REMOTE_ROUTE_BRIDGE}`, {
          method: 'POST',
          headers: {
            authorization: `Bearer ${key}`,
            'content-type': 'application/json',
            [REMOTE_CSRF_HEADER]: '1',
          },
          body: '{"channel":"geniro:getSettings","args":[]}',
        });
        assert.equal(bridged.status, 401);
        assert.equal(await status('/api/v1/settings'), 404);

        const { id } = await client.start({
          agent: 'linus',
          message: `WORK ${join(home, 'never')}`,
        });
        await assert.rejects(
          async () => {
            for await (const frame of client.follow(id)) {
              if (frame.event === 'state' && frame.caughtUp) {
                await geniro('keys', 'revoke', 'CI');
              }
            }
          },
          { status: 401 },
        );
        assert.equal((await cli(['watch', id])).code, 4);
        assert.equal(await status('/api/v1/chats'), 401);
        assert.match(await geniro('keys'), /no access keys/);
      },
    );

    it('is written down nowhere', LIMIT, async () => {
      await stop();
      const files = readdirSync(home, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => join(entry.parentPath, entry.name));
      assert.ok(files.some((path) => path.endsWith('access-keys.json')));
      assert.deepEqual(
        files.filter((path) => readFileSync(path).includes(key)),
        [],
      );
    });
  });
});
