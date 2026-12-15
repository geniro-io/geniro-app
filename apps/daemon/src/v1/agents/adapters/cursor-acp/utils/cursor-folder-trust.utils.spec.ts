import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  cursorFolderRefusal,
  isGeniroFolder,
} from './cursor-folder-trust.utils';

let root: string;
let data: string;
let project: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'cursor-trust-'));
  data = join(root, 'Geniro');
  project = join(root, 'Geniro-project');
  mkdirSync(join(data, 'worktrees', 'task-1', 'apps'), { recursive: true });
  mkdirSync(project);
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('isGeniroFolder', () => {
  it('holds for a task worktree and a folder inside it', () => {
    expect(isGeniroFolder(join(data, 'worktrees', 'task-1'), data)).toBe(true);
    expect(
      isGeniroFolder(join(data, 'worktrees', 'task-1', 'apps'), data),
    ).toBe(true);
  });

  it('holds when the data folder is itself reached through a link', () => {
    const link = join(root, 'linked-data');
    symlinkSync(data, link);
    expect(
      isGeniroFolder(join(realpathSync(data), 'worktrees', 'task-1'), link),
    ).toBe(true);
  });

  it('is false for the data folder itself, a project, a name that only starts alike and a missing folder', () => {
    expect(isGeniroFolder(data, data)).toBe(false);
    expect(isGeniroFolder(root, data)).toBe(false);
    expect(isGeniroFolder(project, data)).toBe(false);
    expect(isGeniroFolder(join(data, 'worktrees', 'gone'), data)).toBe(false);
  });

  it('is false for a link inside the data folder that leads to a project', () => {
    const link = join(data, 'worktrees', 'link');
    symlinkSync(project, link);
    expect(isGeniroFolder(link, data)).toBe(false);
  });
});

describe('cursorFolderRefusal', () => {
  it('names the folder and the command that allows it, quoted for a shell', () => {
    expect(
      cursorFolderRefusal(
        "Invalid request: Workspace Trust Required: /Users/me/My Work/shop is not trusted. Run 'agent' in this folder interactively to decide, or start the ACP server with --trust, --yolo, or -f if you trust it.",
      ),
    ).toBe(
      "Cursor does not trust the folder /Users/me/My Work/shop yet, so it did not start there. To allow it, run cd '/Users/me/My Work/shop' && cursor-agent in Terminal, choose to trust the folder, then try again here.",
    );
  });

  it('is null for any other refusal', () => {
    expect(cursorFolderRefusal('Authentication required')).toBeNull();
  });
});
