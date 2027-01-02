import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';

import { electronBinary } from '../check-native.mjs';
import { BROWSER_KEYCHAIN_FLAGS } from '../stand/lib.mjs';

const FIXTURES = join(import.meta.dirname, 'fixtures', 'electron-window');
const ROOT = join(import.meta.dirname, '..', '..');

describe('the pinned Electron', () => {
  const profile = mkdtempSync(join(tmpdir(), 'electron-window-'));
  after(() => rmSync(profile, { recursive: true, force: true, maxRetries: 3 }));

  /**
   * What a page shown in a window of its own named as its outcome. The answer
   * ends the wait: Electron's teardown after it takes seconds on a loaded Mac.
   */
  const outcomeOf = async (...args) => {
    const { ELECTRON_RUN_AS_NODE: _, ...env } = process.env;
    const child = spawn(
      electronBinary(ROOT),
      [
        join(FIXTURES, 'main.cjs'),
        `--user-data-dir=${profile}`,
        ...args,
        ...BROWSER_KEYCHAIN_FLAGS,
        ...(process.platform === 'linux'
          ? ['--no-sandbox', '--disable-gpu', '--ozone-platform=headless']
          : []),
      ],
      { env, stdio: ['ignore', 'pipe', 'pipe'], detached: true },
    );
    const exited = new Promise((resolve) => {
      child.once('exit', (code, signal) => resolve(signal ?? code));
      child.once('error', (error) => resolve(error.message));
    });
    const endGroup = () => {
      try {
        process.kill(-child.pid, 'SIGKILL');
      } catch {
        // Already gone.
      }
    };
    const hung = setTimeout(endGroup, 60_000);
    let output = '';
    let errors = '';
    child.stderr.setEncoding('utf8').on('data', (chunk) => (errors += chunk));
    try {
      for await (const chunk of child.stdout.setEncoding('utf8')) {
        output += chunk;
        const line = /^\{"outcome":.*\}$(?=\n)/m.exec(output);
        if (line) {
          return JSON.parse(line[0]).outcome;
        }
      }
      assert.fail(`no outcome, Electron ended with ${await exited}\n${errors}`);
    } finally {
      clearTimeout(hung);
      endGroup();
      await exited;
    }
  };

  // electron/electron#56405
  it('keeps the window when a style is read inside a skipped row that holds a size container', async () => {
    assert.equal(await outcomeOf(), 'survived');
  });

  it('sees what stands within one screen of a scrolled view, and nothing folded away or further off', async () => {
    const source = readFileSync(
      join(ROOT, 'apps/ui/src/renderer/components/when-seen.ts'),
      'utf8',
    );
    const page = join(profile, 'near.html');
    writeFileSync(
      page,
      `${readFileSync(join(FIXTURES, 'near.html'), 'utf8')}<script>
${stripTypeScriptTypes(source).replaceAll('export ', '')}
const frame = () =>
  new Promise((resolve) => {
    const observer = new IntersectionObserver(() => {
      observer.disconnect();
      resolve();
    });
    observer.observe(document.body);
  });
const answered = async () => {
  await frame();
  await frame();
};
(async () => {
  const seen = [];
  scroller.scrollTop = scroller.scrollHeight;
  for (const picture of document.querySelectorAll('.picture')) {
    whenSeen(picture, true, () => seen.push(picture.dataset.name));
  }
  await answered();
  const atEnd = seen.splice(0).sort();
  scroller.scrollTop -= 600;
  await answered();
  document.title = 'outcome: ' + JSON.stringify({
    view: [innerWidth, innerHeight],
    atEnd,
    afterScroll: seen,
  });
})();
</script>`,
    );

    assert.deepEqual(JSON.parse(await outcomeOf(`--page=${page}`)), {
      view: [800, 600],
      atEnd: [
        'half a screen above',
        'in a sheet over the page',
        'tile on screen',
      ],
      afterScroll: ['two screens above'],
    });
  });
});
