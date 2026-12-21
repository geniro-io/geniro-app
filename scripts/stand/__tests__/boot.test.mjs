import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';

import { prepareProfile } from '../boot.mjs';
import { STAND_AGENT_KINDS, standAgentsOffPath } from '../lib.mjs';

const WT = '/Users/dev/Library/Application Support/Geniro/worktrees/0b22';

describe('prepareProfile', () => {
  const roots = [];
  const prepare = (values) => {
    const dir = mkdtempSync(join(tmpdir(), 'stand boot profile '));
    roots.push(dir);
    prepareProfile(WT, 0, { profile: dir, ...values });
    return {
      dir,
      cliPaths: JSON.parse(readFileSync(join(dir, 'settings.json'), 'utf8'))
        .cliPaths,
    };
  };
  after(() => roots.forEach((dir) => rmSync(dir, { recursive: true, force: true })));

  it('pins every agent CLI to its stub unless --real-agents is given', () => {
    const { dir, cliPaths } = prepare({ 'real-agents': false });
    assert.deepEqual(
      cliPaths,
      Object.fromEntries(
        STAND_AGENT_KINDS.map((kind) => [kind, standAgentsOffPath(dir, kind)]),
      ),
    );
  });

  it('pins nothing with --real-agents', () => {
    assert.deepEqual(prepare({ 'real-agents': true }).cliPaths, {});
  });

  it('prepares the stand home with its denials and links no login, even with --real-agents', () => {
    const { dir } = prepare({ 'real-agents': true });
    const home = join(dir, 'home');
    assert.deepEqual(
      JSON.parse(
        readFileSync(join(home, '.claude', 'settings.json'), 'utf8'),
      ).deniedMcpServers.map((entry) => entry.serverName),
      ['claude-artifacts', 'claude-in-chrome'],
    );
    assert.equal(existsSync(join(home, 'Library')), false);
    assert.equal(existsSync(join(home, '.codex')), false);
  });
});
