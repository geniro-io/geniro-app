import { existsSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { tempDir } from '../../agents/__tests__/temp-dir';
import { npxInOwnFolder } from './npx-own-folder';

function commandOf(command: string, ...args: string[]) {
  return { id: 'global/docs', command, args, env: {}, folder: '/work' };
}

describe('npxInOwnFolder', () => {
  it.each([
    ['npx', '-y', 'docs-mcp'],
    ['/opt/homebrew/bin/npx', 'docs-mcp'],
    ['npm', 'exec', '--', 'docs-mcp'],
    ['npm', '--yes', 'x', 'docs-mcp'],
  ])('starts %s %s %s in the given folder', (command, ...args) => {
    const dir = join(tempDir('npx-own-'), 'npx');

    expect(npxInOwnFolder(commandOf(command, ...args), dir)).toMatchObject({
      command,
      args,
      folder: dir,
    });
  });

  it.each([
    ['node', 'server.js'],
    ['npm', 'run', 'mcp'],
    ['uvx', 'docs-mcp'],
  ])('leaves %s %s as it is', (command, ...args) => {
    const dir = join(tempDir('npx-own-'), 'npx');
    const given = commandOf(command, ...args);

    expect(npxInOwnFolder(given, dir)).toBe(given);
    expect(existsSync(dir)).toBe(false);
  });
});
