import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, it } from 'node:test';

const STAND = join(import.meta.dirname, '..', 'remote-stand', 'remote-stand.mjs');

const dirs = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

/** `up one` against a `docker` that writes down what it was asked. */
function up({ freeMb, fails }) {
  const dir = mkdtempSync(join(tmpdir(), 'geniro-stand-docker-'));
  dirs.push(dir);
  writeFileSync(
    join(dir, 'docker'),
    `#!/bin/sh
echo "$*" >> '${dir}/asked'
case "$*" in
  *MemAvailable*) printf '${freeMb}\\n999999\\n' ;;
  "${fails} "*) case "$*" in *-d*) touch '${dir}/made' ;; esac; exit 1 ;;
  "run -d"*) touch '${dir}/made' ;;
  "ps -a --filter label=geniro.remote-stand=one "*) [ ! -e '${dir}/made' ] || echo geniro-stand-one ;;
esac
`,
  );
  chmodSync(join(dir, 'docker'), 0o755);
  const { status, stderr } = spawnSync(process.execPath, [STAND, 'up', 'one'], {
    encoding: 'utf8',
    env: { PATH: `${dir}:/usr/bin:/bin`, HOME: dir },
  });
  const asked = existsSync(join(dir, 'asked'))
    ? readFileSync(join(dir, 'asked'), 'utf8').trim().split('\n')
    : [];
  return { status, stderr, asked };
}

describe('a container that plays a server', () => {
  it('builds nothing on a Docker machine without room for it', () => {
    const { status, stderr, asked } = up({ freeMb: 3000, fails: 'nothing' });

    assert.equal(status, 1);
    assert.match(stderr, /not started: 3000 MB of memory free/);
    assert.equal(asked.some((line) => line.startsWith('build')), false);
    assert.equal(asked.some((line) => line.startsWith('run -d')), false);
  });

  for (const fails of ['run -d', 'exec']) {
    it(`takes away its own container, by name, when ${fails} fails`, () => {
      const { status, asked } = up({ freeMb: 99999, fails });

      assert.equal(status, 1);
      assert.deepEqual(
        asked.filter((line) => /^(rm|stop|kill|system|container|image) /.test(line)),
        ['rm -f -v geniro-stand-one'],
      );
    });
  }
});
