import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';

import { addClient } from '../client-package.mjs';

const program = mkdtempSync(join(tmpdir(), 'geniro-client-program-'));
after(() => rmSync(program, { recursive: true, force: true }));

describe('the client as an archive carries it', () => {
  it('gives a program everything the package says it exports, and the command', () => {
    const target = join(program, 'node_modules', '@geniro', 'client');
    addClient(target);
    const { exports, bin } = JSON.parse(
      readFileSync(join(target, 'package.json'), 'utf8'),
    );
    const run = (...args) => {
      const { status, stdout, stderr } = spawnSync(process.execPath, args, {
        cwd: program,
        encoding: 'utf8',
      });
      assert.equal(status, 0, stderr);
      return stdout;
    };

    for (const path of Object.keys(exports)) {
      const name = join('@geniro/client', path);
      const how = path.endsWith('.json') ? ", { with: { type: 'json' } }" : '';
      assert.notEqual(
        run(
          '--input-type=module',
          '-e',
          `console.log(Object.keys(await import('${name}'${how})).join())`,
        ).trim(),
        '',
      );
    }
    assert.match(run(join(target, bin.geniro), '--help'), /geniro login/);
  });
});
