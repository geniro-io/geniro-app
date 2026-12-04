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

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { appendUpdateLog, openUpdateLog, updateLogPath } from './update-log';

const electron = vi.hoisted(() => ({
  userData: '',
  openPath: vi.fn<(path: string) => Promise<string>>(),
}));
vi.mock('electron', () => ({
  app: { getPath: () => electron.userData },
  shell: { openPath: electron.openPath },
}));

const NOW = new Date('2026-12-04T10:00:00.000Z');

let dir: string;
let path: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'update-log-'));
  path = join(dir, 'logs', 'update.log');
  electron.userData = dir;
  electron.openPath.mockReset().mockResolvedValue('');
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

describe('openUpdateLog', () => {
  it('creates the log with one line when nothing has been written, and opens it', async () => {
    expect(existsSync(updateLogPath())).toBe(false);

    expect(await openUpdateLog()).toEqual({ opened: true, reason: null });

    expect(electron.openPath).toHaveBeenCalledWith(updateLogPath());
    const lines = readFileSync(updateLogPath(), 'utf8').trim().split('\n');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('INFO  no update has run yet');
  });

  it('opens an existing log without writing to it', async () => {
    appendUpdateLog(
      updateLogPath(),
      'info',
      'updating Geniro 1.0.0 to 1.1.0',
      {},
      { now: NOW },
    );
    const before = readFileSync(updateLogPath(), 'utf8');

    await openUpdateLog();

    expect(readFileSync(updateLogPath(), 'utf8')).toBe(before);
  });

  it('reports why the system would not open the log', async () => {
    electron.openPath.mockResolvedValueOnce(
      'No application knows how to open the file',
    );

    expect(await openUpdateLog()).toEqual({
      opened: false,
      reason: 'No application knows how to open the file',
    });
  });
});

describe('updateLogPath', () => {
  it('sits in logs/update.log under the user data folder', () => {
    expect(updateLogPath()).toBe(join(dir, 'logs', 'update.log'));
  });
});
