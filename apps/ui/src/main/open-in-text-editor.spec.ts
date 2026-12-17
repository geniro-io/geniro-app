import type * as ChildProcess from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import type * as FsPromises from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const child = vi.hoisted(() => ({
  execFile: vi.fn(
    (
      _file: string,
      _args: readonly string[],
      done: (error: Error | null) => void,
    ) => {
      done(null);
    },
  ),
}));

vi.mock('node:child_process', async (importOriginal) => ({
  ...(await importOriginal<typeof ChildProcess>()),
  execFile: child.execFile,
}));

const files = vi.hoisted(() => ({ statFailure: null as Error | null }));

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof FsPromises>();
  return {
    ...actual,
    stat: (...args: Parameters<typeof actual.stat>) =>
      files.statFailure === null
        ? actual.stat(...args)
        : Promise.reject(files.statFailure),
  };
});

const { openInTextEditor } = await import('./open-in-text-editor');

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'text-editor-'));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
  child.execFile.mockClear();
  files.statFailure = null;
});

describe('openInTextEditor', () => {
  it('hands a file to open -t as one argument, through no shell', async () => {
    const path = join(dir, 'run me.command');
    writeFileSync(path, 'echo hi');

    expect(await openInTextEditor(path)).toEqual({ opened: true });
    expect(child.execFile).toHaveBeenCalledWith(
      '/usr/bin/open',
      ['-t', expect.stringContaining('run me.command')],
      expect.any(Function),
    );
  });

  it('refuses a folder, an app bundle included, and opens nothing', async () => {
    const bundle = join(dir, 'Tool.app');
    mkdirSync(bundle);

    expect(await openInTextEditor(bundle)).toEqual({
      opened: false,
      reason: 'that is not a file',
    });
    expect(child.execFile).not.toHaveBeenCalled();
  });

  it('says so for a path with nothing at it', async () => {
    expect(await openInTextEditor(join(dir, 'gone.md'))).toEqual({
      opened: false,
      reason: 'nothing is at that path',
    });
  });

  it('answers a file it may not look at with the reason, never a rejection', async () => {
    const path = join(dir, 'locked.md');
    writeFileSync(path, '# locked');
    files.statFailure = new Error('EACCES: permission denied');

    expect(await openInTextEditor(path)).toEqual({
      opened: false,
      reason: 'EACCES: permission denied',
    });
    expect(child.execFile).not.toHaveBeenCalled();
  });

  it('passes on why open failed', async () => {
    const path = join(dir, 'notes.md');
    writeFileSync(path, '# notes');
    child.execFile.mockImplementationOnce((_file, _args, done) => {
      done(new Error('no text editor'));
    });

    expect(await openInTextEditor(path)).toEqual({
      opened: false,
      reason: 'no text editor',
    });
  });
});
