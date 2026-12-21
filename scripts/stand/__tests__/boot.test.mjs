import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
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
});
