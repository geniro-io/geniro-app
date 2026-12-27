import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

import {
  LaunchRefused,
  STAND_LAUNCH_ENV,
  STAND_LAUNCH_ID,
  checkAppProof,
  checkLaunchOwner,
  checkLaunchRecord,
  checkPhoneProof,
  launchPages,
  launchRoots,
  newLaunchId,
  parseLaunchId,
  pidsOfLaunch,
} from '../launch.mjs';
import { appCommand, appNamesLaunch, resolveAppBundle } from '../boot.mjs';
import {
  buildKillList,
  isRendererTarget,
  isStandAlive,
  readProcessTable,
  rendererUrlOf,
} from '../lib.mjs';
import { launchToStop } from '../stop.mjs';
import { waitUntil } from './wait-until.mjs';

const CDP = fileURLToPath(new URL('../cdp.mjs', import.meta.url));
const FAKE = fileURLToPath(new URL('./fake-cdp.mjs', import.meta.url));
const APP_STAND_LAUNCH = fileURLToPath(
  new URL('../../../apps/ui/src/main/stand-launch.ts', import.meta.url),
);

const ID = 'stand-0123456789abcdef';
const STARTED = 'Mon Dec 21 10:00:00 2026';
const BROWSER = 'b7c1e3a0-0000-4000-8000-000000000001';

const record = (patch = {}) => ({
  launchId: ID,
  kind: 'stand',
  status: 'up',
  worktree: '/wt',
  slot: 0,
  ports: { daemon: 47625, cdp: 9333 },
  renderer: 'http://localhost:5173/',
  owner: { pid: 500, started: STARTED, browserId: BROWSER },
  ...patch,
});

const proc = (pid, started = STARTED, command = 'Electron') => ({
  pid,
  ppid: 1,
  pgid: pid,
  uid: 501,
  started,
  command,
});

describe('launch ids', () => {
  it('are new each time and shaped as their kind', () => {
    const one = newLaunchId('stand');
    assert.match(one, /^stand-[0-9a-f]{16}$/);
    assert.notEqual(one, newLaunchId('stand'));
    assert.match(newLaunchId('phone'), /^phone-[0-9a-f]{16}$/);
  });

  it('refuses a bare port, so a port alone never picks a stand', () => {
    assert.throws(() => parseLaunchId('9333'), LaunchRefused);
    assert.throws(() => parseLaunchId(undefined), /not a launch id/);
    assert.equal(parseLaunchId(ID), ID);
  });

  it('shares its env name and id shape with the app that reads them', () => {
    const source = readFileSync(APP_STAND_LAUNCH, 'utf8');
    assert.match(
      source,
      new RegExp(`STAND_LAUNCH_ENV = '${STAND_LAUNCH_ENV}'`),
    );
    assert.ok(
      source.includes(`STAND_LAUNCH_ID = ${STAND_LAUNCH_ID.toString()}`),
      'the id pattern differs from apps/ui/src/main/stand-launch.ts',
    );
  });
});

describe('a launch record', () => {
  it('lets only a launch that came up be driven', () => {
    assert.equal(checkLaunchRecord(ID, record()), null);
    assert.match(
      checkLaunchRecord(ID, record({ status: 'failed', error: 'timed out' })),
      /failed to start \(timed out\)/,
    );
    assert.match(
      checkLaunchRecord(ID, record({ status: 'starting' })),
      /never finished starting/,
    );
    assert.match(
      checkLaunchRecord(ID, record({ status: 'stopped', stoppedAt: 'x' })),
      /was stopped at x/,
    );
    assert.match(checkLaunchRecord(ID, null), /no launch/);
    assert.match(
      checkLaunchRecord(ID, record({ launchId: 'stand-ffffffffffffffff' })),
      /names stand-ffff/,
    );
  });
});

describe('the owner of the CDP port', () => {
  const owner = (patch) =>
    checkLaunchOwner({
      record: record(),
      listeners: [500],
      proc: proc(500),
      browserId: BROWSER,
      ...patch,
    });

  it('is the launch when pid, start time and browser all match', () => {
    assert.equal(owner({}), null);
    assert.equal(owner({ listeners: [500, 500] }), null);
  });

  it('is someone else when another pid listens: the port was taken over', () => {
    assert.match(
      owner({ listeners: [777], proc: proc(777, STARTED, 'Google Chrome') }),
      /belongs to pid 777 \(Google Chrome\).*another session holds the port/,
    );
  });

  it('is someone else when the pid started at another time: the pid was reused', () => {
    assert.match(
      owner({ proc: proc(500, 'Mon Dec 21 11:00:00 2026') }),
      /the pid was reused/,
    );
  });

  it('is someone else when the browser id changed', () => {
    assert.match(
      owner({ browserId: 'other' }),
      /browser on CDP port 9333 is other/,
    );
    assert.match(owner({ browserId: null }), /is unreadable/);
  });

  it('is unknown when nobody or several processes listen', () => {
    assert.match(owner({ listeners: [], proc: null }), /launch .* is gone/);
    assert.match(owner({ listeners: [500, 501] }), /several listeners/);
    assert.match(owner({ proc: null }), /cannot be read/);
  });
});

describe('the page proof', () => {
  it('passes only when the app names this launch', () => {
    assert.equal(checkAppProof(record(), { href: 'x', launch: ID }), null);
    assert.match(
      checkAppProof(record(), { href: 'x', launch: 'stand-ffffffffffffffff' }),
      /reports launch stand-ffff/,
    );
    assert.match(
      checkAppProof(record(), {
        href: 'x',
        launch: null,
        reason: 'this build reports no launch',
      }),
      /reports launch none \(this build reports no launch\)/,
    );
  });

  const phone = {
    launchId: 'phone-0123456789abcdef',
    kind: 'phone',
    stand: ID,
    ports: { cdp: 9339, gateway: 47616 },
  };
  const phoneProof = (patch) =>
    checkPhoneProof({
      record: phone,
      stand: record(),
      proof: { href: 'http://127.0.0.1:47616/', launch: ID },
      gatewayListeners: [500],
      gatewayProc: proc(500),
      ...patch,
    });

  it("passes a phone whose page its stand's own app serves, paired or not", () => {
    assert.equal(phoneProof({}), null);
    assert.equal(
      phoneProof({
        proof: {
          href: 'http://127.0.0.1:47616/',
          launch: null,
          reason: 'pair first',
        },
      }),
      null,
    );
  });

  it('refuses a phone whose gateway or page belongs to someone else', () => {
    assert.match(
      phoneProof({ gatewayListeners: [900], gatewayProc: proc(900) }),
      /held by pid 900, not by stand/,
    );
    assert.match(
      phoneProof({ gatewayProc: proc(500, 'Mon Dec 21 11:00:00 2026') }),
      /not by stand/,
    );
    assert.match(
      phoneProof({ proof: { href: 'http://127.0.0.1:47617/', launch: ID } }),
      /not its stand's gateway/,
    );
    assert.match(
      phoneProof({
        proof: {
          href: 'http://127.0.0.1:47616/',
          launch: 'stand-ffffffffffffffff',
        },
      }),
      /reports launch stand-ffff/,
    );
  });

  it('proves a phone on its gateway page', () => {
    const lan = {
      id: 'a',
      type: 'page',
      url: 'http://127.0.0.1:47616/#/chats',
    };
    const other = { id: 'b', type: 'page', url: 'http://127.0.0.1:5173/' };
    assert.deepEqual(launchPages(phone, [other, lan]), [lan]);
  });

  const page = (url) => ({ id: url, type: 'page', url });

  it('proves an app on its main window, not on a local page or a window of its own beside it', () => {
    const local = page('http://127.0.0.1:8080/index.html');
    const served = page('http://localhost:5173/test.html');
    const window = page('http://localhost:5173/#/chats');
    const popout = page('http://localhost:5173/#browser-window?run=r1&title=T');
    assert.deepEqual(launchPages(record(), [local, served, popout, window]), [
      window,
    ]);
  });

  it('knows the window of each way a stand runs the app', () => {
    const temp = realpathSync(mkdtempSync(join(tmpdir(), 'renderer-')));
    try {
      const built = join(temp, 'wt', 'apps', 'ui', 'out', 'renderer');
      const bundle = join(temp, 'Geniro.app');
      mkdirSync(built, { recursive: true });
      mkdirSync(bundle);
      writeFileSync(join(built, 'index.html'), '');
      symlinkSync(join(temp, 'wt'), join(temp, 'linked'));
      const windows = {
        dev: rendererUrlOf('dev', { viteUrl: 'http://localhost:5199/' }),
        built: rendererUrlOf('built', { worktree: join(temp, 'linked') }),
        app: rendererUrlOf('app', { bundle }),
      };
      const own = {
        dev: 'http://localhost:5199/#/chats',
        built: `${pathToFileURL(join(built, 'index.html')).href}#/chats`,
        app: pathToFileURL(
          join(bundle, 'Contents/Resources/app.asar/out/renderer/index.html'),
        ).href,
      };
      const others = [
        'http://localhost:8080/',
        'file:///tmp/notes/renderer/index.html',
      ];
      for (const [mode, renderer] of Object.entries(windows)) {
        assert.equal(isRendererTarget(page(own[mode]), renderer), true, mode);
        for (const url of others) {
          assert.equal(
            isRendererTarget(page(url), renderer),
            false,
            `${mode} ${url}`,
          );
        }
      }
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
  });
});

describe("a launch's own processes", () => {
  it('are the recorded ones that are still the same process', () => {
    const table = new Map([
      [500, proc(500)],
      [600, proc(600, 'Mon Dec 21 11:00:00 2026')],
    ]);
    assert.deepEqual(
      launchRoots(table, {
        owner: { pid: 500, started: STARTED },
        parent: { pid: 600, started: STARTED },
        daemon: { pid: 700, started: STARTED },
      }),
      [500],
    );
    assert.deepEqual(launchRoots(table, { owner: { pid: 500 } }), []);
  });

  it('are told from another process of the same worktree by the launch id they were started with', async () => {
    const id = 'stand-10000000000000aa';
    const start = (env) =>
      spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], {
        env: { ...process.env, ...env },
        stdio: 'ignore',
      });
    const own = start({ [STAND_LAUNCH_ENV]: id });
    const others = [
      start({}),
      start({ [STAND_LAUNCH_ENV]: 'stand-10000000000000bb' }),
    ];
    try {
      const pids = [own, ...others].map((child) => child.pid);
      await waitUntil('the launch id to be read', own.pid, () =>
        pidsOfLaunch(pids, id).includes(own.pid),
      );
      assert.deepEqual(pidsOfLaunch(pids, id), [own.pid]);
    } finally {
      [own, ...others].forEach((child) => child.kill('SIGKILL'));
    }
  });
});

describe('a stand record', () => {
  it('is alive only while its parent is the process the boot started', () => {
    const state = {
      worktree: '/wt',
      pids: { parent: 100, parentStarted: STARTED },
    };
    assert.equal(isStandAlive(state, new Map([[100, proc(100)]])), true);
    assert.equal(
      isStandAlive(
        state,
        new Map([[100, proc(100, 'Tue Dec 22 10:00:00 2026')]]),
      ),
      false,
    );
  });
});

describe('a built or packaged app', () => {
  it('runs the built app through electron-vite preview and a bundle by its own binary, each on the CDP port', () => {
    const at = { worktree: '/wt', electronVite: '/wt/ev.js', cdpPort: 9393 };
    assert.deepEqual(appCommand('built', at).args, [
      '/wt/ev.js',
      'preview',
      '--skipBuild',
      '--',
      '--remote-debugging-port=9393',
    ]);
    assert.deepEqual(appCommand('dev', at).args.slice(1, 2), ['dev']);
    assert.deepEqual(
      appCommand('app', { ...at, app: '/wt/release/Geniro.app' }),
      {
        command: '/wt/release/Geniro.app/Contents/MacOS/Geniro',
        args: ['--remote-debugging-port=9393'],
        cwd: '/wt',
      },
    );
  });

  it('refuses an installed app, a path that is no bundle and a bundle with no binary', () => {
    assert.throws(
      () => resolveAppBundle('/Applications/Geniro.app'),
      /the user's own/,
    );
    assert.throws(
      () => resolveAppBundle('/tmp/Geniro'),
      /must name an app bundle/,
    );
    const empty = mkdtempSync(join(tmpdir(), 'bundle-'));
    try {
      mkdirSync(join(empty, 'Geniro.app'));
      assert.throws(
        () => resolveAppBundle(join(empty, 'Geniro.app')),
        /holds no Contents/,
      );
    } finally {
      rmSync(empty, { recursive: true, force: true });
    }
  });

  it("signals the stand's own bundle but keeps any other Geniro.app", () => {
    const bundle = '/wt/release/mac-arm64/Geniro.app';
    const table = new Map([
      [
        700,
        proc(
          700,
          STARTED,
          `${bundle}/Contents/MacOS/Geniro --remote-debugging-port=9393`,
        ),
      ],
      [
        701,
        {
          ...proc(
            701,
            STARTED,
            '/Users/me/Apps/Geniro.app/Contents/MacOS/Geniro',
          ),
          ppid: 700,
        },
      ],
    ]);
    const options = { uid: 501, keep: new Set(), trustRoots: true };
    assert.deepEqual(
      buildKillList(table, [700], { ...options, bundle }).kill.map(
        (p) => p.pid,
      ),
      [700],
    );
    assert.deepEqual(buildKillList(table, [700], options).kill, []);
  });
});

describe('stop.mjs scoped to a launch', () => {
  const read = (id) => (id === ID ? record() : null);

  it("stops only this worktree's own stand launch", () => {
    assert.equal(
      launchToStop({ named: ID, worktree: '/wt', read }).launchId,
      ID,
    );
    assert.throws(
      () => launchToStop({ named: ID, worktree: '/other', read }),
      /the stand of \/wt, not a stand of \/other; nothing was signalled/,
    );
    assert.throws(
      () =>
        launchToStop({
          named: 'stand-ffffffffffffffff',
          worktree: '/wt',
          read,
        }),
      /no launch/,
    );
    assert.throws(
      () => launchToStop({ named: '9333', worktree: '/wt', read }),
      LaunchRefused,
    );
  });

  it('takes the launch the last boot recorded when none is named, and only its own', () => {
    assert.equal(
      launchToStop({ worktree: '/wt', state: { launchId: ID }, read }).launchId,
      ID,
    );
    assert.equal(
      launchToStop({ worktree: '/other', state: { launchId: ID }, read }),
      null,
    );
    assert.equal(launchToStop({ worktree: '/wt', state: {}, read }), null);
  });
});

/** cdp.mjs against a fake CDP endpoint that logs every request it gets: a refusal must come before anything is sent to a page. */
describe('cdp.mjs, end to end', () => {
  let temp;
  let launches;
  const servers = [];

  before(() => {
    temp = mkdtempSync(join(tmpdir(), 'launch-'));
    launches = join(temp, 'geniro-stands', 'launches');
    mkdirSync(launches, { recursive: true });
  });

  after(() => {
    for (const child of servers) child.kill('SIGKILL');
    rmSync(temp, { recursive: true, force: true });
  });

  async function fakeServer(name, proofLaunch, port = 0, otherPage = '') {
    const portFile = join(temp, `${name}.port`);
    const log = join(temp, `${name}.log`);
    writeFileSync(log, '');
    const child = spawn(
      process.execPath,
      [FAKE, portFile, log, BROWSER, proofLaunch, String(port), otherPage],
      { stdio: 'ignore' },
    );
    servers.push(child);
    const listening = await waitUntil(
      `${name}'s port`,
      child.pid,
      () => existsSync(portFile) && readFileSync(portFile, 'utf8'),
    );
    const started = readProcessTable().get(child.pid).started;
    return {
      child,
      port: Number(listening),
      owner: { pid: child.pid, started, browserId: BROWSER },
      lines: () => readFileSync(log, 'utf8').split('\n').filter(Boolean),
    };
  }

  const writeRecord = (id, patch) =>
    writeFileSync(
      join(launches, `${id}.json`),
      JSON.stringify(record({ launchId: id, ...patch })),
    );

  function startCdp(args) {
    const child = spawn(process.execPath, [CDP, ...args], {
      env: { ...process.env, TMPDIR: temp },
    });
    let out = '';
    let err = '';
    child.stdout.on('data', (chunk) => (out += chunk));
    child.stderr.on('data', (chunk) => (err += chunk));
    const done = new Promise((resolve) =>
      child.on('close', (code) => resolve({ code, out, err })),
    );
    return { pid: child.pid, done };
  }

  const cdp = (args) => startCdp(args).done;

  const actions = (lines) =>
    lines.filter(
      (line) => line.startsWith('upgrade') || line === 'http /json/list',
    );

  it('refuses a bare port and sends nothing', async () => {
    const { code, err } = await cdp(['9333', 'eval', '1']);
    assert.equal(code, 3);
    assert.match(err, /not a launch id/);
  });

  it('refuses the id of a failed boot before it touches the port', async () => {
    const fake = await fakeServer('failed', ID);
    const id = 'stand-1000000000000001';
    writeRecord(id, {
      status: 'failed',
      error: 'timed out waiting for the renderer',
      ports: { cdp: fake.port },
      owner: fake.owner,
    });
    const { code, err } = await cdp([id, 'eval', '1']);
    assert.equal(code, 3);
    assert.match(err, /failed to start \(timed out waiting for the renderer\)/);
    assert.deepEqual(fake.lines(), []);
  });

  it('refuses when another process holds the recorded port, before any page is opened', async () => {
    const fake = await fakeServer('taken', ID);
    const id = 'stand-1000000000000002';
    const self = readProcessTable().get(process.pid);
    writeRecord(id, {
      ports: { cdp: fake.port },
      owner: { pid: process.pid, started: self.started, browserId: BROWSER },
    });
    const { code, err } = await cdp([id, 'shot', join(temp, 'x.png')]);
    assert.equal(code, 3);
    assert.match(err, /another session holds the port/);
    assert.deepEqual(actions(fake.lines()), []);
    assert.equal(existsSync(join(temp, 'x.png')), false);
  });

  it('refuses a reused pid and another browser on the same pid', async () => {
    const fake = await fakeServer('reused', ID);
    const reused = 'stand-1000000000000003';
    writeRecord(reused, {
      ports: { cdp: fake.port },
      owner: { ...fake.owner, started: 'Mon Jan  1 00:00:00 2024' },
    });
    const first = await cdp([reused, 'eval', '1']);
    assert.equal(first.code, 3);
    assert.match(first.err, /the pid was reused/);
    const browser = 'stand-1000000000000004';
    writeRecord(browser, {
      ports: { cdp: fake.port },
      owner: { ...fake.owner, browserId: 'another-browser' },
    });
    const second = await cdp([browser, 'eval', '1']);
    assert.equal(second.code, 3);
    assert.match(second.err, /is b7c1e3a0.*not launch .* another-browser/);
    assert.deepEqual(actions(fake.lines()), []);
  });

  it('refuses before the first action when the page names another launch', async () => {
    const fake = await fakeServer('stranger', 'stand-ffffffffffffffff');
    const id = 'stand-1000000000000005';
    writeRecord(id, { ports: { cdp: fake.port }, owner: fake.owner });
    const { code, err } = await cdp([id, 'width', '390', 'then', 'eval', '1']);
    assert.equal(code, 3);
    assert.match(
      err,
      /reports launch stand-ffffffffffffffff, not stand-1000000000000005/,
    );
    const sent = fake.lines().filter((line) => line.startsWith('cdp '));
    assert.deepEqual(sent, ['cdp Runtime.evaluate proof']);
  });

  it('drives its own launch, proving it again before every command of a chain', async () => {
    const id = 'stand-1000000000000006';
    const fake = await fakeServer('own', id);
    writeRecord(id, { ports: { cdp: fake.port }, owner: fake.owner });
    const { code, out, err } = await cdp([
      id,
      'eval',
      '1',
      'then',
      'eval',
      '2',
    ]);
    assert.equal(code, 0, err);
    assert.deepEqual(out.trim().split('\n'), ['42', '42']);
    const sent = fake.lines().filter((line) => line.startsWith('cdp '));
    const commands = sent
      .map((line, index) => [line, sent[index - 1]])
      .filter(([line]) => line === 'cdp Runtime.evaluate');
    assert.equal(commands.length, 2);
    for (const [, before] of commands) {
      assert.equal(before, 'cdp Runtime.evaluate proof');
    }
  });

  it('drives its own window with a local page open beside it', async () => {
    const id = 'stand-1000000000000008';
    const fake = await fakeServer('beside', id, 0, 'http://127.0.0.1:8080/');
    writeRecord(id, { ports: { cdp: fake.port }, owner: fake.owner });
    const { code, out, err } = await cdp([id, 'eval', '1']);
    assert.equal(code, 0, err);
    assert.equal(out.trim(), '42');
  });

  for (const [state, id, otherPage] of [
    ['open', 'stand-1000000000000009', 'http://localhost:5173/'],
    [
      'still loading',
      'stand-100000000000000a',
      'http://localhost:5173/#/loading',
    ],
  ]) {
    it(`drives its own window with the dev server's page ${state} first in the in-app browser`, async () => {
      const fake = await fakeServer(id, id, 0, otherPage);
      writeRecord(id, { ports: { cdp: fake.port }, owner: fake.owner });
      const { code, out, err } = await cdp([id, 'eval', '1']);
      assert.equal(code, 0, err);
      assert.equal(out.trim(), '42');
    });
  }

  it("lets a boot find its app with the dev server's page listed before it, and still refuses another launch's", async () => {
    const id = 'stand-100000000000000b';
    const other = 'stand-100000000000000c';
    const renderer = 'http://localhost:5173/';
    const { port } = await fakeServer(id, id, 0, renderer);
    assert.equal(
      await appNamesLaunch({ launchId: id, cdpPort: port, renderer }),
      true,
    );
    await assert.rejects(
      appNamesLaunch({ launchId: other, cdpPort: port, renderer }),
      new RegExp(`not ${other}`),
    );
  });

  it('refuses mid-chain when the port changes hands, and sends the new owner nothing', async () => {
    const id = 'stand-1000000000000007';
    const first = await fakeServer('first', id);
    writeRecord(id, { ports: { cdp: first.port }, owner: first.owner });
    const run = startCdp([id, 'eval', 'handOver', 'then', 'eval', '2']);
    await waitUntil('the port to be released', run.pid, () =>
      first.lines().includes('released'),
    );
    const second = await fakeServer('second', id, first.port);
    first.child.kill('SIGUSR2');
    const { code, out, err } = await run.done;
    assert.equal(code, 3);
    assert.match(out, /42/);
    assert.match(err, /another session holds the port/);
    assert.deepEqual(actions(second.lines()), []);
  });
});
