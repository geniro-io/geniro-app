import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { beforeEach, describe, expect, it } from 'vitest';

import {
  ConnectionMemory,
  type ConnectionRef,
} from './connection-memory.service';

const on = (configDir: string | null, name: string): ConnectionRef => ({
  agent: 'claude',
  configDir,
  name,
});

describe('ConnectionMemory', () => {
  let file: string;
  beforeEach(() => {
    file = join(
      mkdtempSync(join(tmpdir(), 'connection-memory-')),
      'dir/m.json',
    );
  });

  it('keeps what the user said past a restart: joined under one id, then each on its own', () => {
    const linear = on(null, 'linear');
    const other = on('/work', 'claude.ai Linear');
    new ConnectionMemory({ file }).say([linear, other], true);
    const later = new ConnectionMemory({ file });
    expect(later.saidOf(linear)).not.toBeNull();
    expect(later.saidOf(linear)).toBe(later.saidOf(other));
    expect(later.saidOf(on('/work', 'linear'))).toBeNull();

    later.say([linear, other], false);
    expect(later.saidOf(linear)).not.toBe(later.saidOf(other));
  });

  it('remembers what worked on the account it worked on, and writes nothing for what it knows', () => {
    const memory = new ConnectionMemory({ file });
    memory.noteWorking('claude', '/work', ['notion']);
    expect(memory.everWorked(on('/work', 'notion'))).toBe(true);
    expect(memory.everWorked(on(null, 'notion'))).toBe(false);
    writeFileSync(file, 'untouched');
    memory.noteWorking('claude', '/work', ['notion']);
    expect(readFileSync(file, 'utf8')).toBe('untouched');
  });

  it('knows nothing from a file it cannot read, and still answers', () => {
    const memory = new ConnectionMemory({ file });
    memory.noteWorking('claude', null, ['notion']);
    writeFileSync(file, '{');
    expect(new ConnectionMemory({ file }).everWorked(on(null, 'notion'))).toBe(
      false,
    );
  });
});
