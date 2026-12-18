import assert from 'node:assert/strict';
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { after, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const SKIP = new Set(['node_modules', '.git', '__tests__']);
const SPREAD = /\.\.\.BROWSER_KEYCHAIN_FLAGS/;
const CHROME_FOR_TESTING = 'Google Chrome for Testing';
const BROWSER_LAUNCH = /\b(?:chromium|puppeteer|browserType)\.launch\w*\(/g;
const FLAG_IN_ARRAY = /['"`]--(?:headless|remote-debugging-port)/g;
const ELECTRON_LAUNCHERS = new Set(['scripts/stand/boot.mjs']);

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

/**
 * What a script starts a Chrome with, and where it forgets the keychain flags:
 * a `chromium.launch…(…)` call, an array holding `--headless` or
 * `--remote-debugging-port`, and any script that names Chrome for Testing at all.
 * Electron stands start Electron, whose Safe Storage item is not Chromium's.
 */
function launchesIn(path, source, root) {
  const label = relative(root, path);
  const sites = [];
  for (const hit of source.matchAll(BROWSER_LAUNCH)) {
    sites.push({
      what: hit[0],
      text: balanced(source, hit.index + hit[0].length - 1, '(', ')'),
    });
  }
  if (!ELECTRON_LAUNCHERS.has(label)) {
    for (const hit of source.matchAll(FLAG_IN_ARRAY)) {
      const text = enclosing(source, hit.index, '[', ']');
      if (text) {
        sites.push({ what: hit[0].slice(1), text });
      }
    }
    if (source.includes(CHROME_FOR_TESTING)) {
      sites.push({ what: CHROME_FOR_TESTING, text: source });
    }
  }
  return sites.map((site) => ({ ...site, label }));
}

function sweep(root, dirs) {
  return dirs
    .flatMap((dir) => scripts(join(root, dir)))
    .flatMap((path) => launchesIn(path, readFileSync(path, 'utf8'), root));
}

const unsafe = (sites) => sites.filter((site) => !SPREAD.test(site.text));

describe('every launch of a Chrome in the repo', () => {
  it('spreads BROWSER_KEYCHAIN_FLAGS into the arguments of the launch itself', () => {
    const sites = sweep(ROOT, ['scripts', '.claude/skills']);
    assert.ok(
      sites.length >= 2,
      'the sweep found no launch: its patterns are stale',
    );
    assert.deepEqual(
      unsafe(sites).map((site) => `${site.label}: ${site.what}`),
      [],
    );
  });
});

describe('the launch sweep', () => {
  const temp = mkdtempSync(join(tmpdir(), 'launch-sweep-'));
  after(() => rmSync(temp, { recursive: true, force: true }));

  function scan(files) {
    const root = mkdtempSync(join(temp, 'root-'));
    for (const [name, source] of Object.entries(files)) {
      mkdirSync(dirname(join(root, name)), { recursive: true });
      writeFileSync(join(root, name), source);
    }
    return [
      ...new Set(unsafe(sweep(root, ['scripts'])).map((site) => site.label)),
    ];
  }

  const CHROME_PATH =
    '/x/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing';

  it('fails a script that starts Chrome for Testing by its path, flags or not', () => {
    assert.deepEqual(
      scan({
        'scripts/a.mjs': `spawn('${CHROME_PATH}', ['--remote-debugging-port=9']);`,
        'scripts/b.mjs': `spawn('${CHROME_PATH}', []);`,
        'scripts/c.mjs': `spawn('${CHROME_PATH}', ['--headless=new', ...BROWSER_KEYCHAIN_FLAGS]);`,
      }).sort(),
      ['scripts/a.mjs', 'scripts/b.mjs'],
    );
  });

  it('fails every Playwright launch call that leaves the flags out, persistent contexts too', () => {
    assert.deepEqual(
      scan({
        'scripts/a.mjs': "chromium.launch({ args: ['--no-sandbox'] });",
        'scripts/b.mjs':
          "chromium.launchPersistentContext('', { args: ['--no-sandbox'] });",
        'scripts/c.mjs':
          'puppeteer.launch({ args: [...BROWSER_KEYCHAIN_FLAGS] });',
        'scripts/d.mjs':
          "chromium.launchPersistentContext('', { args: [...BROWSER_KEYCHAIN_FLAGS] });",
      }).sort(),
      ['scripts/a.mjs', 'scripts/b.mjs'],
    );
  });

  it('fails a launch that drops the spread but keeps the import', () => {
    assert.deepEqual(
      scan({
        'scripts/a.mjs':
          "import { BROWSER_KEYCHAIN_FLAGS } from './lib.mjs';\nchromium.launch({ args: ['--no-sandbox'] });",
      }),
      ['scripts/a.mjs'],
    );
  });

  it('fails an argument array that holds a Chrome flag without the list', () => {
    assert.deepEqual(
      scan({
        'scripts/a.mjs': "const args = ['--headless=new', '--no-first-run'];",
        'scripts/b.mjs': "const args = ['--remote-debugging-port=9333'];",
        'scripts/c.mjs':
          "const args = ['--headless=new', ...BROWSER_KEYCHAIN_FLAGS];",
      }).sort(),
      ['scripts/a.mjs', 'scripts/b.mjs'],
    );
  });

  it('lets only the named Electron launcher start Electron with a debugging port', () => {
    const electron =
      "spawn(node, [electronVite, 'dev', '--', '--remote-debugging-port=9333']);";
    assert.deepEqual(
      scan({
        'scripts/stand/boot.mjs': electron,
        'scripts/stand/other.mjs': electron,
      }),
      ['scripts/stand/other.mjs'],
    );
  });
});
