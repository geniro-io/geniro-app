import { execFile, execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import {
  mkdtempSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { delimiter, join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { promisify } from 'node:util';

const STAND = join(import.meta.dirname, 'remote-stand.mjs');
const WAIT_MS = 180_000;
const run = promisify(execFile);

export async function until(what, read, withinMs = WAIT_MS) {
  for (const end = Date.now() + withinMs; ;) {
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
          [
            STAND,
            'up',
            name,
            '--port',
            String(port),
            '--memory',
            memory,
          ].concat(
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
          await there(
            'sudo journalctl -u geniro -n 2000 --no-pager 2>&1 | grep -v \'"msg":"Request \' | tail -40',
          ).catch(String),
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
        execFileSync(process.execPath, [STAND, 'down', name], {
          stdio: 'inherit',
        });
      }
    }
  }
}

/** Asks on the machine itself: the daemon as Geniro does, the gateway as an owner's window does. */
const ASK = `
let text = '';
process.stdin.on('data', (chunk) => { text += chunk; }).on('end', async () => {
  const { gateway, session, method, path, body } = JSON.parse(text);
  const daemon = JSON.parse(require('fs').readFileSync(process.env.HOME + '/.local/share/geniro/daemon.json', 'utf8'));
  const response = await fetch('http://127.0.0.1:' + (gateway ? 47617 : daemon.port) + path, {
    method,
    headers: {
      ...(gateway ? { cookie: 'geniro_remote=' + session, 'x-geniro-remote': '1' } : { authorization: 'Bearer ' + daemon.token }),
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  console.log(JSON.stringify({ status: response.status, text: await response.text() }));
});`;

/** Asks a server through its own shell; a refusal is an error. */
export function askerOf(there) {
  return async (request) => {
    const { status, text } = JSON.parse(
      await there(
        `node -e '${ASK.replaceAll("'", `'\\''`)}'`,
        JSON.stringify(request),
      ),
    );
    if (status >= 300) {
      throw new Error(
        `${request.method} ${request.path} answered ${status}: ${text}`,
      );
    }
    return text === '' ? null : JSON.parse(text);
  };
}

/** Has a server's agents answered by its stand model. */
export async function playModel(there) {
  await there(
    'printf "ANTHROPIC_BASE_URL=http://127.0.0.1:8099\\nCLAUDE_CODE_OAUTH_TOKEN=any-words\\n" >> ~/.config/geniro/server.env; mkdir -p ~/work; sudo systemctl restart geniro',
  );
}

/** The Mac's own copy of a repository, on a branch `origin` has; a server is `origin` for itself. */
export function repository() {
  const folder = join(
    realpathSync(mkdtempSync(join(tmpdir(), 'geniro-shelf-'))),
    'shelf',
  );
  const git = (...args) =>
    execFileSync('git', ['-C', folder, ...args], { encoding: 'utf8' }).trim();
  execFileSync('git', ['init', '-q', '-b', 'main', folder]);
  git('config', 'user.name', 'Shelf');
  git('config', 'user.email', 'shelf@example.test');
  writeFileSync(join(folder, 'README.md'), '# Shelf\n');
  git('add', '-A');
  git('commit', '-qm', 'feat: a shelf');
  git('remote', 'add', 'origin', 'git://127.0.0.1/shelf.git');
  const bundle = `${folder}.bundle`;
  git('bundle', 'create', '-q', bundle, 'main');
  git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  return {
    folder,
    git,
    serveTo: async (there) => {
      await there('cat > ~/shelf.bundle.b64', readFileSync(bundle, 'base64'));
      await there(
        'mkdir -p ~/git; base64 -d ~/shelf.bundle.b64 > ~/shelf.bundle; git clone -q --bare -b main ~/shelf.bundle ~/git/shelf.git; sudo systemd-run --quiet --unit shelf-git --uid geniro git daemon --export-all --listen=127.0.0.1 --base-path=/home/geniro/git',
      );
    },
  };
}
