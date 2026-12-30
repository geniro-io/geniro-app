import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';

import { electronBinary } from '../check-native.mjs';
import { BROWSER_KEYCHAIN_FLAGS } from '../stand/lib.mjs';

describe('the pinned Electron', () => {
  const profile = mkdtempSync(join(tmpdir(), 'electron-window-'));
  after(() => rmSync(profile, { recursive: true, force: true }));

  // electron/electron#56405
  it('keeps the window when a style is read inside a skipped row that holds a size container', () => {
    const { ELECTRON_RUN_AS_NODE: _, ...env } = process.env;
    const output = execFileSync(
      electronBinary(join(import.meta.dirname, '..', '..')),
      [
        join(import.meta.dirname, 'fixtures', 'electron-window', 'main.cjs'),
        `--user-data-dir=${profile}`,
        ...BROWSER_KEYCHAIN_FLAGS,
        ...(process.platform === 'linux'
          ? ['--no-sandbox', '--disable-gpu', '--ozone-platform=headless']
          : []),
      ],
      {
        encoding: 'utf8',
        env,
        stdio: ['ignore', 'pipe', 'pipe'],
        timeout: 60_000,
      },
    );
    assert.match(output, /\{"outcome":"survived"\}/);
  });
});
