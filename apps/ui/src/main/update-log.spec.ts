import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { appendUpdateLog } from './update-log';

const NOW = new Date('2026-12-04T10:00:00.000Z');

let dir: string;
let path: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'update-log-'));
  path = join(dir, 'logs', 'update.log');
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('appendUpdateLog', () => {
  it('writes the time, the level, the message and the context as key="value"', () => {
    appendUpdateLog(
      path,
      'info',
      'updating Geniro 1.4.0 to 1.5.0',
      { kind: 'update-install-started', version: '1.5.0' },
      { now: NOW },
    );

    expect(readFileSync(path, 'utf8')).toBe(
      '2026-12-04T10:00:00.000Z INFO  updating Geniro 1.4.0 to 1.5.0 kind="update-install-started" version="1.5.0"\n',
    );
  });

  it.each([
    ['info', 'INFO  '],
    ['warn', 'WARN  '],
    ['error', 'ERROR '],
  ] as const)('pads the %s level to one column', (level, column) => {
    appendUpdateLog(path, level, 'message', {}, { now: NOW });

    expect(readFileSync(path, 'utf8')).toBe(
      `2026-12-04T10:00:00.000Z ${column}message\n`,
    );
  });

  it('keeps a message that spans lines on one line', () => {
    appendUpdateLog(
      path,
      'error',
      'first line\nsecond line',
      { error: 'first\nsecond' },
      { now: NOW },
    );

    const lines = readFileSync(path, 'utf8').split('\n');
    expect(lines).toHaveLength(2);
    expect(lines[0]).toBe(
      '2026-12-04T10:00:00.000Z ERROR first line second line error="first\\nsecond"',
    );
  });

  it('creates the log readable by its owner only', () => {
    appendUpdateLog(path, 'info', 'first', {}, { now: NOW });

    expect(statSync(path).mode & 0o777).toBe(0o600);
  });

  it('moves the full log to <path>.1 once the next line would pass maxBytes', () => {
    const older = 'a'.repeat(100);
    const newer = 'b'.repeat(100);
    appendUpdateLog(path, 'info', older, {}, { now: NOW, maxBytes: 150 });

    appendUpdateLog(path, 'info', newer, {}, { now: NOW, maxBytes: 150 });

    expect(readFileSync(`${path}.1`, 'utf8')).toContain(older);
    expect(readFileSync(path, 'utf8')).toContain(newer);
    expect(readFileSync(path, 'utf8')).not.toContain(older);
  });

  it('does not rotate while the next line still fits', () => {
    appendUpdateLog(path, 'info', 'first', {}, { now: NOW, maxBytes: 1000 });

    appendUpdateLog(path, 'info', 'second', {}, { now: NOW, maxBytes: 1000 });

    expect(existsSync(`${path}.1`)).toBe(false);
    expect(readFileSync(path, 'utf8')).toContain('first');
    expect(readFileSync(path, 'utf8')).toContain('second');
  });

  it('never throws when its folder cannot be created', () => {
    const blocker = join(dir, 'blocker');
    writeFileSync(blocker, '');

    expect(() =>
      appendUpdateLog(
        join(blocker, 'update.log'),
        'error',
        'x',
        {},
        { now: NOW },
      ),
    ).not.toThrow();
  });
});
