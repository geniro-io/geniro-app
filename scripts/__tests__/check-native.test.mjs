import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';

import { betterSqliteUnderElectron, electronBinary } from '../check-native.mjs';

describe('betterSqliteUnderElectron', () => {
  const empty = mkdtempSync(join(tmpdir(), 'check native '));
  mkdirSync(join(empty, 'apps', 'daemon'), { recursive: true });
  writeFileSync(join(empty, 'apps', 'daemon', 'package.json'), '{}');
  after(() => rmSync(empty, { recursive: true, force: true }));

  it('names the native binary it loaded and the Electron it ran under', () => {
    const result = betterSqliteUnderElectron();
    assert.equal(result.ok, true, result.reason);
    assert.match(result.binary, /better_sqlite3\.node$|prebuilds\/[\w-]+\.node$/);
    assert.match(result.electron, /^\d+\.\d+\.\d+/);
    assert.match(result.sqlite, /^3\.\d+/);
  });

  it('fails with the load error when better-sqlite3 cannot be required', () => {
    const result = betterSqliteUnderElectron({
      root: empty,
      electron: electronBinary(join(import.meta.dirname, '..', '..')),
    });
    assert.equal(result.ok, false);
    assert.match(result.reason, /Cannot find module 'better-sqlite3'/);
  });

  it('resolves better-sqlite3 from moduleDir, not from the daemon folder', () => {
    const result = betterSqliteUnderElectron({
      root: empty,
      moduleDir: join(import.meta.dirname, '..', '..', 'apps', 'daemon'),
      electron: electronBinary(join(import.meta.dirname, '..', '..')),
    });
    assert.equal(result.ok, true, result.reason);
    assert.match(result.binary, /better_sqlite3\.node$|prebuilds\/[\w-]+\.node$/);
  });

  it('fails when the Electron binary is missing', () => {
    const result = betterSqliteUnderElectron({
      root: empty,
      electron: join(empty, 'no-electron'),
    });
    assert.equal(result.ok, false);
    assert.match(result.reason, /ENOENT/);
  });
});
