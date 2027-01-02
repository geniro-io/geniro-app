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

const STANDS = join(import.meta.dirname, '..', 'remote-stand');
const STAND = join(STANDS, 'remote-stand.mjs');

const REMOVES = /^(rm|stop|kill|system|container|image) /;

const dirs = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

/** `up one` against a `docker` that writes down what it was asked. */
function up({ freeMb = 99999, fails = 'nothing', taken = false, script = [STAND, 'up', 'one'] }) {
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
  "ps -aq --filter label=geniro.remote-stand.made-by="*) [ ! -e '${dir}/made' ] || echo made-by-this-run ;;
  "ps -a --filter label=geniro.remote-stand="*)
    ${taken ? 'echo "geniro-stand-${4##*=}"' : ':'} ;;
esac
`,
  );
  chmodSync(join(dir, 'docker'), 0o755);
  const { status, stderr } = spawnSync(process.execPath, script, {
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
    const { status, stderr, asked } = up({ freeMb: 3000 });

    assert.equal(status, 1);
    assert.match(stderr, /not started: 3000 MB of memory free/);
    assert.equal(asked.some((line) => line.startsWith('build')), false);
    assert.equal(asked.some((line) => line.startsWith('run -d')), false);
  });

  for (const [what, script] of [
    ['a second stand of that name', [STAND, 'up', 'one']],
    ['the whole run', [join(STANDS, 'flow.mjs'), 'geniro-server.tar.gz']],
  ]) {
    it(`leaves a stand that has the name already as it is: ${what}`, () => {
      const { status, stderr, asked } = up({ taken: true, script });

      assert.equal(status, 1);
      assert.match(stderr, /is up already/);
      assert.deepEqual(asked.filter((line) => REMOVES.test(line)), []);
    });
  }

  for (const fails of ['run -d', 'exec']) {
    it(`takes away the container it made, and no other, when ${fails} fails`, () => {
      const { status, asked } = up({ fails });

      assert.equal(status, 1);
      assert.deepEqual(
        asked.filter((line) => REMOVES.test(line)),
        ['rm -f -v made-by-this-run'],
      );
    });
  }
});
