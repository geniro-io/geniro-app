import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  BROWSER_KEYCHAIN_FLAGS,
  PHONES_ROOT,
  PHONE_HEIGHT,
  STANDS_ROOT,
  buildKillList,
  checkPhoneStop,
  chromeForTestingPaths,
  defaultTarget,
  findChromeForTesting,
  isPhoneProfile,
  missingKeychainFlags,
  parsePhoneUrl,
  parsePhoneWidth,
  parsePsTable,
  phoneChromeArgs,
  phoneDrive,
  phoneProcessPids,
  phonePort,
  phoneProfileDir,
  pickPhoneSlot,
  slotPorts,
} from '../lib.mjs';

const HOME = '/Users/dev';
const PROFILE = phoneProfileDir(9339, 'a1b2c3');
const CHROME_APP =
  'Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing';

const chromeArgs = (profile = PROFILE) =>
  phoneChromeArgs({ profile, port: 9339 });

describe('the phone browser command line', () => {
  it('always carries the two flags that keep Chromium off the login Keychain', () => {
    const args = chromeArgs();
    assert.deepEqual(BROWSER_KEYCHAIN_FLAGS, [
      '--use-mock-keychain',
      '--password-store=basic',
    ]);
    for (const flag of BROWSER_KEYCHAIN_FLAGS) {
      assert.ok(args.includes(flag), `${flag} missing from ${args}`);
    }
    assert.deepEqual(missingKeychainFlags(args), []);
  });

  it('names the flags a launch lacks', () => {
    assert.deepEqual(
      missingKeychainFlags(['--headless=new', '--use-mock-keychain']),
      ['--password-store=basic'],
    );
    assert.deepEqual(missingKeychainFlags([]), BROWSER_KEYCHAIN_FLAGS);
  });

  it('runs headless on the given port and profile as an iPhone at three pixels per point', () => {
    const args = phoneChromeArgs({ profile: PROFILE, port: 9339 });
    assert.ok(args.includes('--headless=new'));
    assert.ok(args.includes('--remote-debugging-port=9339'));
    assert.ok(args.includes(`--user-data-dir=${PROFILE}`));
    assert.ok(args.includes('--force-device-scale-factor=3'));
    assert.ok(
      args.some(
        (arg) => arg.startsWith('--user-agent=') && arg.includes('iPhone'),
      ),
    );
  });

  it('leaves the width to CDP, since a headless window is never narrower than 500px', () => {
    assert.ok(!chromeArgs().some((arg) => arg.startsWith('--window-size')));
    assert.equal(
      phoneDrive(9379, 360),
      `node scripts/stand/cdp.mjs 9379 phone 360x${PHONE_HEIGHT} then`,
    );
  });
});

describe('the phone profile', () => {
  it('lives under the temp folder, never under the user library', () => {
    assert.ok(PROFILE.startsWith(`${tmpdir()}/`), PROFILE);
    assert.ok(PROFILE.startsWith(`${STANDS_ROOT}/`), PROFILE);
    assert.ok(!PROFILE.startsWith(join(homedir(), 'Library')), PROFILE);
    assert.equal(isPhoneProfile(PROFILE), true);
  });

  it('refuses everything that is not a one-off phone profile', () => {
    for (const profile of [
      `${HOME}/Library/Application Support/Geniro`,
      `${HOME}/Library/Application Support/Google/Chrome`,
      `${HOME}/.geniro`,
      HOME,
      PHONES_ROOT,
      STANDS_ROOT,
      join(STANDS_ROOT, 'wt-1a2b3c4d-slot0'),
      `${PROFILE}/sub`,
      `${PHONES_ROOT}-other/phone-9339-a1b2c3`,
      `${PHONES_ROOT}/phone-9339-a1b2c3/../../x`,
      join(PHONES_ROOT, 'phone-9339'),
    ]) {
      assert.equal(isPhoneProfile(profile), false, profile);
    }
  });
});

describe('phone ports', () => {
  it('sits six above its slot stand CDP port and collides with no stand port', () => {
    assert.equal(phonePort(0), 9339);
    assert.equal(phonePort(3), 9369);
    const standPorts = new Set();
    for (let slot = 0; slot < 10; slot++) {
      standPorts.add(slotPorts(slot).daemon);
      standPorts.add(slotPorts(slot).cdp);
    }
    for (let slot = 0; slot < 10; slot++) {
      assert.equal(standPorts.has(phonePort(slot)), false, String(slot));
    }
  });

  it('picks the lowest slot whose phone port is free, and null when none is', () => {
    const busy = new Set([phonePort(0), phonePort(1)]);
    assert.equal(
      pickPhoneSlot((port) => busy.has(port)),
      2,
    );
    assert.equal(
      pickPhoneSlot(() => true),
      null,
    );
  });
});

describe('phone options', () => {
  it('takes whole widths of a phone and refuses the rest', () => {
    assert.equal(parsePhoneWidth('390'), 390);
    assert.equal(parsePhoneWidth('360'), 360);
    for (const bad of ['200', '1200', '390.5', 'wide', '']) {
      assert.throws(() => parsePhoneWidth(bad), /--width/, bad);
    }
  });

  it('opens only http and https pages', () => {
    assert.equal(
      parsePhoneUrl('http://192.168.1.20:52380/'),
      'http://192.168.1.20:52380/',
    );
    for (const bad of [
      'file:///etc/hosts',
      'javascript:alert(1)',
      'nope',
      '',
    ]) {
      assert.throws(() => parsePhoneUrl(bad), /--url/, bad);
    }
  });
});

describe('finding Chrome for Testing', () => {
  const list = (tree) => (dir) => tree[dir] ?? [];
  const tree = {
    [`${HOME}/.agent-browser/browsers`]: [
      'chrome-9.0.1',
      'chrome-152.0.7977.42',
      'notes',
    ],
    [`${HOME}/Library/Caches/ms-playwright`]: [
      'chromium-1208',
      'chromium-1223',
      'ffmpeg-1011',
      'chromium_headless_shell-1223',
    ],
  };

  it('tries the newest agent-browser build first, then the newest Playwright one', () => {
    const paths = chromeForTestingPaths({
      home: HOME,
      env: {},
      list: list(tree),
    });
    assert.equal(
      paths[0],
      `${HOME}/.agent-browser/browsers/chrome-152.0.7977.42/${CHROME_APP}`,
    );
    assert.equal(
      paths[1],
      `${HOME}/.agent-browser/browsers/chrome-9.0.1/${CHROME_APP}`,
    );
    assert.equal(
      paths[2],
      `${HOME}/Library/Caches/ms-playwright/chromium-1223/chrome-mac-arm64/${CHROME_APP}`,
    );
    assert.ok(paths.every((path) => path.endsWith(CHROME_APP)));
  });

  it('takes the first build that exists', () => {
    const wanted = `${HOME}/Library/Caches/ms-playwright/chromium-1223/chrome-mac-arm64/${CHROME_APP}`;
    assert.equal(
      findChromeForTesting({
        home: HOME,
        env: {},
        list: list(tree),
        exists: (path) => path === wanted,
      }),
      wanted,
    );
  });

  it('says what to install when there is none', () => {
    assert.throws(
      () =>
        findChromeForTesting({
          home: HOME,
          env: {},
          list: () => [],
          exists: () => false,
        }),
      /agent-browser install/,
    );
  });

  it('honours GENIRO_PHONE_CHROME, but never an installed application', () => {
    const custom = '/opt/chrome/Google Chrome for Testing';
    assert.equal(
      findChromeForTesting({
        home: HOME,
        env: { GENIRO_PHONE_CHROME: custom },
        exists: () => true,
      }),
      custom,
    );
    assert.throws(
      () =>
        findChromeForTesting({
          home: HOME,
          env: { GENIRO_PHONE_CHROME: custom },
          exists: () => false,
        }),
      /does not exist/,
    );
    assert.throws(
      () =>
        findChromeForTesting({
          home: HOME,
          env: {
            GENIRO_PHONE_CHROME:
              '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
          },
          exists: () => true,
        }),
      /installed application/,
    );
  });
});

describe('stopping a phone', () => {
  const STARTED = 'Thu Dec 18 17:50:00 2026';
  const record = { pid: 4242, port: 9339, profile: PROFILE, started: STARTED };
  const command = `/c/${CHROME_APP} --headless=new --remote-debugging-port=9339 --user-data-dir=${PROFILE} --use-mock-keychain`;
  const proc = { pid: 4242, ppid: 1, uid: 501, started: STARTED, command };
  const check = (change = {}) =>
    checkPhoneStop({ pid: 4242, record, proc, uid: 501, ...change });

  it('accepts the phone it started', () => {
    assert.equal(check(), null);
  });

  it('accepts a phone that is already gone, so its leftovers can be cleaned', () => {
    assert.equal(check({ proc: undefined }), null);
  });

  it('refuses a pid it has no record of', () => {
    assert.match(check({ record: null }), /not a phone this helper started/);
    assert.match(
      check({ pid: 777, record }),
      /not a phone this helper started/,
    );
  });

  it('refuses pids that are not processes of a user', () => {
    for (const pid of [0, 1, -3, 1.5, NaN]) {
      assert.match(check({ pid }), /not a process id/, String(pid));
    }
  });

  it('refuses a pid that now belongs to another process', () => {
    assert.match(
      check({ proc: { ...proc, started: 'Fri Dec 19 09:00:00 2026' } }),
      /another process/,
    );
    assert.match(
      check({ proc: { ...proc, command: '/usr/bin/some-editor --flag' } }),
      /does not run with the phone's profile/,
    );
    assert.match(
      check({ proc: { ...proc, command: command.replace('9339', '9340') } }),
      /does not run with the phone's profile and port/,
    );
  });

  it('refuses a process of another user', () => {
    assert.match(check({ proc: { ...proc, uid: 0 } }), /another user/);
  });

  it('refuses a record whose profile is not a scratch phone profile', () => {
    const forged = {
      ...record,
      profile: `${HOME}/Library/Application Support/Geniro`,
    };
    assert.match(check({ record: forged }), /not a phone's scratch profile/);
  });
});

describe('what stopping signals', () => {
  const record = { pid: 4242, port: 9339, profile: PROFILE };
  const ps = (pid, ppid, command) =>
    `${pid} ${ppid} ${pid} 501 Thu Dec 18 17:50:00 2026 ${command}`;
  const table = parsePsTable(
    [
      ps(1, 0, '/sbin/launchd'),
      ps(900, 1, 'node scripts/stand/phone.mjs stop 4242'),
      ps(
        4242,
        1,
        `/c/${CHROME_APP} --remote-debugging-port=9339 --user-data-dir=${PROFILE} --use-mock-keychain`,
      ),
      ps(
        4250,
        4242,
        `/c/Helper (Renderer) --type=renderer --user-data-dir=${PROFILE}`,
      ),
      ps(4251, 4242, '/c/Helper (GPU) --type=gpu-process'),
      ps(4260, 1, `/c/chrome_crashpad_handler --database=${PROFILE}/Crashpad`),
      ps(
        5000,
        1,
        `/c/${CHROME_APP} --remote-debugging-port=9349 --user-data-dir=${phoneProfileDir(9349, 'ffeedd')}`,
      ),
      ps(
        5001,
        1,
        '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      ),
    ].join('\n'),
  );

  it('names the browser, a helper and the crash handler that carry the profile, never anything by program name', () => {
    assert.deepEqual(
      phoneProcessPids(table, record).sort((a, b) => a - b),
      [4242, 4250, 4260],
    );
  });

  it('adds the helpers under the browser, and leaves another phone, the installed Chrome and the caller alone', () => {
    const { kill } = buildKillList(table, phoneProcessPids(table, record), {
      uid: 501,
      keep: new Set([900]),
      trustRoots: true,
    });
    assert.deepEqual(
      kill.map((p) => p.pid),
      [4242, 4250, 4251, 4260],
    );
  });
});

describe('the default CDP target', () => {
  const app = { type: 'page', url: 'http://localhost:5173/' };
  const lan = { type: 'page', url: 'http://192.168.1.20:52380/' };

  it('is the renderer of the app when there is one', () => {
    assert.equal(defaultTarget([lan, app]), app);
  });

  it('is the only page when none is the renderer, which is how a phone shows its pairing page', () => {
    assert.equal(defaultTarget([lan]), lan);
  });

  it('is none when several pages and no renderer leave it unclear', () => {
    assert.equal(
      defaultTarget([lan, { ...lan, url: 'http://10.0.0.2:80/' }]),
      undefined,
    );
    assert.equal(defaultTarget([]), undefined);
  });
});

describe('every launch of a Chrome in the repo', () => {
  const root = fileURLToPath(new URL('../../../', import.meta.url));
  const LAUNCH =
    /chromium\.launch\(|Google Chrome for Testing\.app\/Contents|--headless=new/;
  const SKIP = new Set(['node_modules', '.git', '__tests__']);

  function scripts(dir) {
    return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) {
        return SKIP.has(entry.name) ? [] : scripts(path);
      }
      return /\.(mjs|cjs|js|ts)$/.test(entry.name) ? [path] : [];
    });
  }

  it('goes through BROWSER_KEYCHAIN_FLAGS', () => {
    const launchers = [
      ...scripts(join(root, 'scripts')),
      ...scripts(join(root, '.claude', 'skills')),
    ].filter((path) => LAUNCH.test(readFileSync(path, 'utf8')));
    assert.ok(
      launchers.length >= 2,
      'the sweep found no launcher: its pattern is stale',
    );
    for (const path of launchers) {
      assert.match(
        readFileSync(path, 'utf8'),
        /BROWSER_KEYCHAIN_FLAGS|--use-mock-keychain/,
        `${relative(root, path)} starts a Chrome without the keychain flags`,
      );
    }
  });
});
