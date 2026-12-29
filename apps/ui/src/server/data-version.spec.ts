import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { describe, expect, it } from 'vitest';

import { readDataVersion } from './data-version';

describe('readDataVersion', () => {
  it('changes with a data step of the daemon or of the settings, and with nothing else', () => {
    const dir = mkdtempSync(join(tmpdir(), 'data-version-'));
    const empty = readDataVersion(dir);
    const db = new DatabaseSync(join(dir, 'geniro.db'));
    db.exec('create table runs (id text)');
    expect(readDataVersion(dir)).toBe(empty);

    db.exec(
      "create table app_migrations (id text); insert into app_migrations values ('0001-a')",
    );
    const first = readDataVersion(dir);
    expect(first).not.toBe(empty);
    db.exec(
      "alter table runs add column title text; insert into runs values ('r', 't')",
    );
    expect(readDataVersion(dir)).toBe(first);

    db.exec("insert into app_migrations values ('0002-b')");
    const second = readDataVersion(dir);
    expect(second).not.toBe(first);
    db.close();

    writeFileSync(join(dir, 'settings.json'), '{"settingsVersion":3}');
    expect(readDataVersion(dir)).not.toBe(second);
  });
});
