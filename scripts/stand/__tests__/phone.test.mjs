import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  BROWSER_KEYCHAIN_FLAGS,
  KILL_CAP,
  PHONES_ROOT,
  PHONE_HEIGHT,
  STANDS_ROOT,
  assertUnderKillCap,
  buildKillList,
  cdpListenerToClose,
  checkPhoneStop,
  chromeForTestingPaths,
  defaultTarget,
  findChromeForTesting,
  hasArgument,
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
  const STARTED = 'Thu Dec 18 17:50:00 2026';
  const record = { pid: 4242, port: 9339, profile: PROFILE, started: STARTED };
  const ps = (pid, ppid, command, started = STARTED) =>
    `${pid} ${ppid} ${pid} 501 ${started} ${command}`;
  const crashpad =
    '/c/chrome_crashpad_handler --monitor-self --database=/Users/dev/Library/Application Support/Google/Chrome for Testing/Crashpad';
  const bystanders = [
    ps(6000, 1, `tail -f ${PROFILE}.log`),
    ps(6001, 1, `vim ${PROFILE}.log`),
    ps(6002, 700, `/bin/zsh -c grep x ${PROFILE}/Default/Preferences`),
    ps(6003, 700, `/bin/zsh -c cat ${PROFILE}.log | head`),
    ps(6004, 1, `/c/${CHROME_APP} --user-data-dir=${PROFILE}x`),
    ps(6005, 1, `/c/${CHROME_APP} --user-data-dir=${PROFILE}/sub`),
    ps(6006, 1, crashpad),
  ];
  const phone = [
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
  ];
  const others = [
    ps(1, 0, '/sbin/launchd'),
    ps(900, 1, 'node scripts/stand/phone.mjs stop 4242'),
    ps(
      5000,
      1,
      `/c/${CHROME_APP} --remote-debugging-port=9349 --user-data-dir=${phoneProfileDir(9349, 'ffeedd')}`,
    ),
    ps(5001, 1, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'),
  ];
  const table = parsePsTable([...others, ...phone, ...bystanders].join('\n'));
  const plan = (rows, keep = [900]) =>
    buildKillList(parsePsTable(rows.join('\n')), phoneProcessPids(parsePsTable(rows.join('\n')), record), {
      uid: 501,
      keep: new Set(keep),
      trustRoots: true,
    });

  it('starts from the recorded browser and the processes started with exactly its profile argument', () => {
    assert.deepEqual(
      phoneProcessPids(table, record).sort((a, b) => a - b),
      [4242, 4250],
    );
  });

  it('never takes a process that only names the profile or its log, whatever it is', () => {
    const picked = phoneProcessPids(table, record);
    for (const row of bystanders) {
      const pid = Number(row.split(' ')[0]);
      assert.equal(picked.includes(pid), false, row);
    }
    assert.deepEqual(plan([...others, ...phone, ...bystanders]).kill.map((p) => p.pid), [4242, 4250, 4251]);
  });

  it('does not take the recorded pid once another process holds it', () => {
    const recycled = [ps(4242, 1, 'vim notes.txt', 'Fri Dec 19 09:00:00 2026')];
    assert.deepEqual(phoneProcessPids(parsePsTable(recycled.join('\n')), record), []);
  });

  it('adds the helpers under the browser, and leaves another phone, the installed Chrome and the caller alone', () => {
    const { kill, kept } = plan([...others, ...phone]);
    assert.deepEqual(
      kill.map((p) => p.pid),
      [4242, 4250, 4251],
    );
    assert.deepEqual(kept, []);
  });

  it('refuses to signal anything over the kill cap, and signals up to it', () => {
    const crowd = (count) =>
      Array.from({ length: count }, (_, at) =>
        ps(7000 + at, 1, `/c/Helper --user-data-dir=${PROFILE}`),
      );
    const over = plan(crowd(KILL_CAP + 1));
    assert.equal(over.overCap, true);
    assert.throws(() => assertUnderKillCap(over), /over the cap/);
    const within = plan(crowd(KILL_CAP));
    assert.equal(within.overCap, false);
    assert.doesNotThrow(() => assertUnderKillCap(within));
  });

  it('asks only a listener on the kill list to close, never whatever else holds the port', () => {
    const { kill } = plan([...others, ...phone]);
    assert.equal(cdpListenerToClose([4242], kill), 4242);
    assert.equal(cdpListenerToClose([9999], kill), undefined);
    assert.equal(cdpListenerToClose([9999, 4242], kill), 4242);
    assert.equal(cdpListenerToClose([], kill), undefined);
  });
});

describe('whole arguments', () => {
  it('finds an argument only as a whole word of the command line', () => {
    assert.equal(hasArgument('a --x=/p b', '--x=/p'), true);
    assert.equal(hasArgument('--x=/p', '--x=/p'), true);
    assert.equal(hasArgument('a --x=/p', '--x=/p'), true);
    assert.equal(hasArgument('a --x=/p2 b', '--x=/p'), false);
    assert.equal(hasArgument('a --x=/p/sub b', '--x=/p'), false);
    assert.equal(hasArgument('a b--x=/p', '--x=/p'), false);
    assert.equal(hasArgument('tail -f /p.log', '--x=/p'), false);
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
  const SKIP = new Set(['node_modules', '.git', '__tests__']);
  const SPREAD = /\.\.\.BROWSER_KEYCHAIN_FLAGS/;

  function scripts(dir) {
    return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) {
        return SKIP.has(entry.name) ? [] : scripts(path);
      }
      return /\.(mjs|cjs|js|ts)$/.test(entry.name) ? [path] : [];
    });
  }

  function balanced(source, from, open, close) {
    let depth = 0;
    for (let at = from; at < source.length; at++) {
      if (source[at] === open) {
        depth++;
      } else if (source[at] === close && --depth === 0) {
        return source.slice(from, at + 1);
      }
    }
    return source.slice(from);
  }

  function enclosing(source, index, open, close) {
    let depth = 0;
    for (let at = index; at >= 0; at--) {
      if (source[at] === close) {
        depth++;
      } else if (source[at] === open) {
        if (depth === 0) {
          return balanced(source, at, open, close);
        }
        depth--;
      }
    }
    return '';
  }

  /** The arguments of each Chrome launch in a source: a `chromium.launch(…)` call, and the array holding a `--headless` flag. */
  const launchArguments = (source) => [
    ...[...source.matchAll(/chromium\.launch\(/g)].map((hit) =>
      balanced(source, hit.index + hit[0].length - 1, '(', ')'),
    ),
    ...[...source.matchAll(/['"]--headless(=new)?['"]/g)].map((hit) =>
      enclosing(source, hit.index, '[', ']'),
    ),
  ];

  it('spreads BROWSER_KEYCHAIN_FLAGS into the arguments of the launch itself', () => {
    const launches = [
      ...scripts(join(root, 'scripts')),
      ...scripts(join(root, '.claude', 'skills')),
    ].flatMap((path) =>
      launchArguments(readFileSync(path, 'utf8')).map((text) => ({
        path,
        text,
      })),
    );
    assert.ok(
      launches.length >= 2,
      'the sweep found no launch: its pattern is stale',
    );
    for (const { path, text } of launches) {
      assert.match(
        text,
        SPREAD,
        `${relative(root, path)} starts a Chrome without ...BROWSER_KEYCHAIN_FLAGS in its arguments`,
      );
    }
  });

  it('reads a launch that drops the flags as one, even when the file still names the list', () => {
    const kept =
      "chromium.launch({ args: ['--no-sandbox', ...BROWSER_KEYCHAIN_FLAGS, ...(x ? [] : ['--y'])] })";
    const dropped =
      "import { BROWSER_KEYCHAIN_FLAGS } from './lib.mjs';\nchromium.launch({ args: ['--no-sandbox', ...(x ? [] : ['--y'])] })";
    const rawArray = "const args = ['--headless=new', '--no-first-run'];";
    assert.equal(launchArguments(kept).length, 1);
    assert.ok(launchArguments(kept).every((text) => SPREAD.test(text)));
    assert.equal(launchArguments(dropped).filter((text) => !SPREAD.test(text)).length, 1);
    assert.equal(launchArguments(rawArray).filter((text) => !SPREAD.test(text)).length, 1);
  });
});
