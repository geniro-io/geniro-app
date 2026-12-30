import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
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
  after(() => rmSync(profile, { recursive: true, force: true }));

  /** What a page shown in a window of its own named as its outcome. */
  const outcomeOf = (...args) => {
    const { ELECTRON_RUN_AS_NODE: _, ...env } = process.env;
    const output = execFileSync(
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
      {
        encoding: 'utf8',
        env,
        stdio: ['ignore', 'pipe', 'inherit'],
        timeout: 60_000,
      },
    );
    return JSON.parse(/\{"outcome":.*\}/.exec(output)[0]).outcome;
  };

  // electron/electron#56405
  it('keeps the window when a style is read inside a skipped row that holds a size container', () => {
    assert.equal(outcomeOf(), 'survived');
  });

  it('sees what stands within one screen of a scrolled view, and nothing folded away or further off', () => {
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

    assert.deepEqual(JSON.parse(outcomeOf(`--page=${page}`)), {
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
