import { execFile, execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { delimiter, join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { promisify } from 'node:util';

const STAND = join(import.meta.dirname, 'remote-stand.mjs');
const WAIT_MS = 180_000;
const run = promisify(execFile);

export async function until(what, read) {
  for (const end = Date.now() + WAIT_MS; ;) {
    const answer = await read();
    if (answer) {
      return answer;
    }
    if (Date.now() > end) {
      throw new Error(`never came: ${what}`);
    }
    await sleep(500);
  }
}

async function freePort() {
  const probe = createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = probe.address();
  probe.close();
  await once(probe, 'close');
  return port;
}

/**
 * Gives `use` machines that nobody else has the names of, and takes down those
 * it put up, and no other, unless told to keep them.
 */
export async function withStands(wanted, keep, use) {
  const ours = [];
  try {
    const machines = [];
    for (const { memory, archive, bare = false } of wanted) {
      const name = `flow-${randomBytes(6).toString('hex')}`;
      const port = await freePort();
      const { address, path } = JSON.parse(
        execFileSync(
          process.execPath,
          [STAND, 'up', name, '--port', String(port), '--memory', memory]
            .concat(
              archive === undefined ? [] : ['--archive', resolve(archive)],
              bare ? ['--bare'] : [],
            ),
          { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] },
        ),
      );
      ours.push({ name, port });
      const there = async (script, input = '') => {
        const said = run(join(path, 'ssh'), [address, script], {
          maxBuffer: 16 * 1024 * 1024,
        });
        said.child.stdin.end(input);
        return (await said).stdout.trim();
      };
      machines.push({
        address,
        path,
        there,
        /** A new line of this server: a restart of its Geniro closes the one before. */
        line: async () =>
          JSON.parse(
            await there(`geniro connect --json --address 127.0.0.1:${port}`),
          ).line,
      });
    }
    process.env.PATH = `${machines[0].path}${delimiter}${process.env.PATH}`;
    try {
      await use(machines);
    } catch (error) {
      for (const { there } of machines) {
        console.log(
          await there('sudo journalctl -u geniro -n 60 --no-pager 2>&1').catch(
            String,
          ),
        );
      }
      throw error;
    }
    console.log('ok');
  } finally {
    for (const { name, port } of ours) {
      if (keep) {
        console.log(`kept: ${name} on port ${port}`);
      } else {
        execFileSync(process.execPath, [STAND, 'down', name], { stdio: 'inherit' });
      }
    }
  }
}

/** Has a server's agents answered by its stand model. */
export async function playModel(there) {
  await there(
    'printf "ANTHROPIC_BASE_URL=http://127.0.0.1:8099\\nCLAUDE_CODE_OAUTH_TOKEN=any-words\\n" >> ~/.config/geniro/server.env; mkdir -p ~/work; sudo systemctl restart geniro',
  );
}
