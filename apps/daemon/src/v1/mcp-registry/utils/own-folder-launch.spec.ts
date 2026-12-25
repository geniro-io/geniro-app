import { execFileSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { tempDir } from '../../agents/__tests__/temp-dir';
import { npxFromCache } from './npx-from-cache';
import { inOwnFolder } from './own-folder-launch';

function commandOf(command: string, ...args: string[]) {
  return { id: 'global/docs', command, args, env: {}, folder: '/work' };
}

function ownDir(): string {
  return join(tempDir('own-folder-'), 'npx');
}

function program(path: string, text: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
  chmodSync(path, 0o755);
}

/** Programs that print the folder they are started in and their arguments. */
function recorders(...names: string[]): string {
  const bin = tempDir('own-folder-bin-');
  for (const name of names) {
    program(
      join(bin, name),
      `#!/bin/sh\n[ "$1" = --version ] && { echo "${'$'}{FAKE_VERSION:-9.0.0}"; exit; }\nprintf '%s\\n' "$PWD" ${name} "$@"\n`,
    );
  }
  return bin;
}

/** What the program the command leads to is started with, its folder first. */
function started(
  folder: string,
  dir: string,
  env: Record<string, string>,
  command: string,
  ...args: string[]
): string[] {
  const launch = inOwnFolder(
    { ...commandOf(command, ...args), folder, env },
    dir,
  );
  return execFileSync(launch.command, launch.args, {
    cwd: launch.folder,
    env: { ...process.env, ...launch.env },
    encoding: 'utf8',
  })
    .trimEnd()
    .split('\n');
}

describe('inOwnFolder', () => {
  it.each([
    ['npx', '-y', 'docs-mcp'],
    ['/opt/homebrew/bin/npx', 'docs-mcp'],
    ['npm', 'exec', '--', 'docs-mcp'],
    ['npm', '--yes', 'x', 'docs-mcp'],
    ['npm', '--loglevel', 'error', 'exec', '-y', 'docs-mcp'],
    ['npm', '--prefix', '/srv/tools', 'exec', '-y', 'docs-mcp'],
  ])('starts %s %s %s in the given folder', (command, ...args) => {
    const dir = ownDir();

    expect(inOwnFolder(commandOf(command, ...args), dir)).toMatchObject({
      command,
      args,
      folder: dir,
    });
  });

  it('starts a server npm finds from npm’s cache too, after a flag with a value', () => {
    const given = commandOf('npm', '--loglevel', 'error', 'exec', 'docs-mcp');

    expect(npxFromCache(given)?.env).toMatchObject({
      npm_config_prefer_offline: 'true',
    });
  });

  it.each([
    ['node', 'server.js'],
    ['npm', 'run', 'mcp'],
    ['npm', '--silent', 'run', 'exec'],
    ['uvx', 'docs-mcp'],
    ['pnpm', 'run', 'dlx'],
    ['yarn', 'start'],
    ['bun', 'run', 'x'],
    ['python3', 'server.py', '-m', 'docs'],
    ['python3', '-c', 'print(1)', '-m', 'docs'],
    ['bash', 'start.sh', '-c', 'npx docs-mcp'],
    ['sh', '-c', 'node server.js'],
    ['sh', '-c', 'echo "run npx docs-mcp yourself"'],
    ['sh', '-c', 'command -v npx'],
    ['bunx', 'docs-mcp'],
  ])('leaves %s %s %s as it is', (command, ...args) => {
    const dir = ownDir();
    const given = { ...commandOf(command, ...args), env: { PATH: '/nowhere' } };

    expect(inOwnFolder(given, dir)).toBe(given);
    expect(existsSync(dir)).toBe(false);
  });

  it.each<[string[], (entry: string, yarnEntry: string) => string[]]>([
    [
      ['pnpm', '--silent', 'dlx', 'docs-mcp@1', '--flag', '-y'],
      (entry) => [
        'pnpm',
        '--package=docs-mcp@1',
        '--silent',
        'dlx',
        entry,
        'docs-mcp@1',
        '--flag',
        '-y',
      ],
    ],
    [
      ['pnpm', 'dlx', '--package', 'docs', 'docs-mcp', 'x'],
      (entry) => [
        'pnpm',
        'dlx',
        '--package',
        'docs',
        entry,
        '-',
        'docs-mcp',
        'x',
      ],
    ],
    [
      ['pnpx', 'docs-mcp'],
      (entry) => ['pnpm', '--package=docs-mcp', 'dlx', entry, 'docs-mcp'],
    ],
    [
      ['yarn', 'dlx', '-q', 'docs-mcp', '--flag'],
      (_entry, yarnEntry) => [
        'yarn',
        'dlx',
        '-q',
        '-p',
        'docs-mcp',
        '-p',
        yarnEntry,
        'geniro-mcp-enter',
        'docs-mcp',
        '--flag',
      ],
    ],
    [
      ['yarn', 'dlx', '-p', 'docs', 'docs-mcp'],
      (_entry, yarnEntry) => [
        'yarn',
        'dlx',
        '-p',
        'docs',
        '-p',
        yarnEntry,
        'geniro-mcp-enter',
        '-',
        'docs-mcp',
      ],
    ],
  ])('starts %j through its own entry', (given, expected) => {
    const dir = ownDir();
    const [command, ...args] = given;
    const launch = inOwnFolder(commandOf(command!, ...args), dir);

    expect([launch.command, ...launch.args]).toEqual(
      expected(
        join(dir, 'server-entry.sh'),
        `geniro-mcp-enter@portal:${join(dir, 'yarn-entry')}`,
      ),
    );
    expect(launch).toMatchObject({
      folder: dir,
      env: { GENIRO_MCP_FOLDER: '/work' },
    });
  });

  it.each([
    [['-m', 'docs', '--port', '1'], [], ['docs', '--port', '1']],
    [['-u', '-X', 'utf8', '-m', 'docs'], ['-u', '-X', 'utf8'], ['docs']],
    [['-um', 'docs'], ['-u'], ['docs']],
    [['-mdocs'], [], ['docs']],
  ])(
    'runs a Python module given as %j without the folder',
    (args, flags, rest) => {
      const launch = inOwnFolder(commandOf('python3', ...args), ownDir());

      expect(launch.args).toEqual([
        ...flags,
        '-c',
        expect.stringContaining('_run_module_as_main'),
        ...rest,
      ]);
      expect(launch.folder).toBe('/work');
    },
  );

  describe('through a shell or env', () => {
    const PNPM = ['--package=docs-mcp', 'dlx'];

    it.each<[string, string[]]>([
      ['a shell', ['sh', '-c', 'pnpm dlx docs-mcp "$PWD"']],
      [
        'a shell after other words',
        [
          'bash',
          '-euo',
          'pipefail',
          '-c',
          'export A=1; exec pnpm dlx docs-mcp "$PWD"',
        ],
      ],
      [
        'a shell in a shell',
        ['sh', '-c', 'bash -c \'pnpm dlx docs-mcp "$PWD"\''],
      ],
      [
        'a shell started by env',
        ['env', 'A=1', 'sh', '-c', 'pnpm dlx docs-mcp "$PWD"'],
      ],
      [
        'a secret read on the way',
        ['sh', '-c', 'KEY=$(echo "a b") pnpm dlx docs-mcp "$PWD"'],
      ],
    ])(
      'finds the runner in %s, the shell’s own folder kept',
      (_name, given) => {
        const folder = realpathSync(tempDir("it's a chat folder-"));
        const dir = join(realpathSync(tempDir('own-folder-')), 'npx');
        const [command, ...args] = given;
        const env = { PATH: `${recorders('pnpm')}:/usr/bin:/bin` };

        expect(started(folder, dir, env, command!, ...args)).toEqual([
          dir,
          'pnpm',
          ...PNPM,
          join(dir, 'server-entry.sh'),
          'docs-mcp',
          folder,
        ]);
      },
    );

    it.each<[string, string[]]>([
      ['A=1 \\\n  npx docs-mcp', ['npx', 'docs-mcp']],
      ['env A=1 \\\n  npx docs-mcp', ['npx', 'docs-mcp']],
      ['exec \\\n  npx docs-mcp', ['npx', 'docs-mcp']],
      ['npm \\\n  exec docs-mcp', ['npm', 'exec', 'docs-mcp']],
      ['npx \\\n  docs-mcp \\\n  a', ['npx', 'docs-mcp', 'a']],
      ...[
        'pnpm \\\n  dlx docs-mcp',
        'pnpm dlx \\\n  docs-mcp',
        'pnpx\\\n docs-mcp',
      ].map((text): [string, string[]] => [
        text,
        ['pnpm', '--package=docs-mcp', 'dlx', '<entry>', 'docs-mcp'],
      ]),
      [
        'bunx \\\n  docs-mcp',
        ['bunx', '--package', 'docs-mcp', '<entry>', 'docs-mcp'],
      ],
    ])('finds the runner in a command over several lines: %j', (text, call) => {
      const folder = realpathSync(tempDir('chat-'));
      const dir = join(realpathSync(tempDir('own-folder-')), 'npx');
      const env = {
        PATH: `${recorders('npx', 'npm', 'pnpm', 'bunx')}:/usr/bin:/bin`,
      };

      expect(started(folder, dir, env, 'sh', '-c', text)).toEqual([
        dir,
        ...call.map((word) =>
          word === '<entry>' ? join(dir, 'server-entry.sh') : word,
        ),
      ]);
    });

    it.each(['python3 -m \\\n  docs a', 'python3 \\\n  -m docs a'])(
      'finds the module in a command over several lines: %j',
      (text) => {
        const folder = realpathSync(tempDir('chat-'));
        const env = { PATH: `${recorders('python3')}:/usr/bin:/bin` };

        expect(started(folder, ownDir(), env, 'sh', '-c', text)).toEqual([
          folder,
          'python3',
          '-c',
          expect.stringContaining('_run_module_as_main'),
          'docs',
          'a',
        ]);
      },
    );

    it.each([
      ['env', '-u', 'B', 'A=1', 'npx', 'docs-mcp'],
      ['env', '-i', 'npx', 'docs-mcp'],
      ['nice', '-n', '5', 'npx', 'docs-mcp'],
    ])('finds the runner after %s %s %s', (command, ...args) => {
      const folder = realpathSync(tempDir('chat-'));
      const dir = join(realpathSync(tempDir('own-folder-')), 'npx');
      const bin = recorders('npx');
      const given = args.includes('-i')
        ? ['-i', `PATH=${bin}:/usr/bin:/bin`, ...args.slice(1)]
        : args;

      expect(
        started(
          folder,
          dir,
          { PATH: `${bin}:/usr/bin:/bin` },
          command,
          ...given,
        ),
      ).toEqual([dir, 'npx', 'docs-mcp']);
    });

    it('leaves a runner as written once the command has gone to a folder of its own', () => {
      const folder = tempDir('chat-');
      const other = realpathSync(tempDir('elsewhere-'));
      const env = {
        PATH: `${recorders('pnpm', 'npx', 'python3')}:/usr/bin:/bin`,
      };
      const text = `cd '${other}' && pnpm dlx docs-mcp a 'b c' && npx tsx x.ts && python3 -u -m docs y`;

      expect(started(folder, ownDir(), env, 'sh', '-c', text)).toEqual([
        ...[other, 'pnpm', 'dlx', 'docs-mcp', 'a', 'b c'],
        ...[other, 'npx', 'tsx', 'x.ts'],
        ...[other, 'python3', '-u', '-m', 'docs', 'y'],
      ]);
    });

    it.each(['inside', 'above'])(
      'still keeps the project out from a folder %s the chat’s',
      (where) => {
        const root = realpathSync(tempDir('repository-'));
        const chat = join(root, 'app');
        mkdirSync(join(chat, 'inner'), { recursive: true });
        const dir = join(realpathSync(tempDir('own-folder-')), 'npx');
        const env = { PATH: `${recorders('npx')}:/usr/bin:/bin` };
        const text = `cd ${where === 'inside' ? 'inner' : '..'} && npx docs-mcp`;

        expect(started(chat, dir, env, 'sh', '-c', text)).toEqual([
          dir,
          'npx',
          'docs-mcp',
        ]);
      },
    );

    it('starts a runner a version manager loads on first use in an interactive shell', () => {
      const folder = tempDir('chat-');
      const home = tempDir('home-');
      const dir = join(realpathSync(tempDir('own-folder-')), 'npx');
      const bin = recorders('node', 'npx');
      writeFileSync(
        join(home, '.zshrc'),
        `node npx() { unset -f node npx; PATH="${bin}:$PATH"; "$0" "$@"; }\n`,
      );
      const env = { HOME: home, ZDOTDIR: home, PATH: '/usr/bin:/bin' };

      expect(
        started(folder, dir, env, 'zsh', '-ic', 'npx docs-mcp').slice(-3),
      ).toEqual([dir, 'npx', 'docs-mcp']);
    });
  });

  it.each([
    ['1.10.0', true],
    ['1.2.21', true],
    ['1.2.20', false],
  ])('starts bunx %s in the given folder: %s', (version, inOwn) => {
    const folder = realpathSync(tempDir('chat-'));
    const dir = join(realpathSync(tempDir('own-folder-')), 'npx');
    const env = {
      PATH: `${recorders('bunx')}:/usr/bin:/bin`,
      FAKE_VERSION: version,
    };

    expect(
      started(folder, dir, env, 'bunx', '--bun', 'docs-mcp', 'a b'),
    ).toEqual(
      inOwn
        ? [
            dir,
            'bunx',
            '--bun',
            '--package',
            'docs-mcp',
            join(dir, 'server-entry.sh'),
            'docs-mcp',
            'a b',
          ]
        : [folder, 'bunx', '--bun', 'docs-mcp', 'a b'],
    );
  });
});

/**
 * bunx 1.2.21 to 1.4.3 as measured: a command it finds is started at once,
 * package installed or not, and only one it cannot find installs the package.
 */
function earlyBunx(): { bin: string; installs: () => number } {
  const bin = tempDir('early-bun-');
  const cache = join(bin, 'cache/node_modules/.bin');
  const log = join(bin, 'installs');
  program(
    join(bin, 'bunx'),
    [
      '#!/bin/sh',
      '[ "$1" = --version ] && { echo 1.3.0; exit; }',
      '[ "$1" = --package ] && shift 2',
      `export PATH='${cache}':"$PATH" npm_execpath=/opt/bin/bun`,
      'if ! command -v "$1" >/dev/null; then',
      `  mkdir -p '${cache}'; echo x >> '${log}'`,
      `  printf '#!/bin/sh\\necho "$PWD $*"\\n' > '${cache}/docs-mcp'; chmod +x '${cache}/docs-mcp'`,
      '  command -v "$1" >/dev/null || { echo "could not determine executable"; exit 1; }',
      'fi',
      'exec "$@"',
      '',
    ].join('\n'),
  );
  return {
    bin,
    installs: () =>
      existsSync(log) ? readFileSync(log, 'utf8').length / 2 : 0,
  };
}

it.each([
  ['a package’s own program', ['docs-mcp', 'a b']],
  ['a named program', ['--package', 'docs', 'docs-mcp', 'a b']],
])('has an early bunx install %s once', (_name, args) => {
  const folder = realpathSync(tempDir('chat-'));
  const dir = join(realpathSync(tempDir('own-folder-')), 'npx');
  const bunx = earlyBunx();
  const env = { PATH: `${bunx.bin}:/usr/bin:/bin` };

  expect(started(folder, dir, env, 'bunx', ...args)).toEqual([`${folder} a b`]);
  expect(started(folder, dir, env, 'bunx', ...args)).toEqual([`${folder} a b`]);
  expect(bunx.installs()).toBe(1);
});

it('names bunx in a message about a server started with it', () => {
  const env = { PATH: recorders('bunx') };

  expect(
    inOwnFolder({ ...commandOf('bunx', 'docs-mcp'), env }, ownDir()),
  ).toMatchObject({
    command: expect.stringMatching(/server-run\.sh$/),
    shownAs: 'bunx',
  });
});

describe('the entry of a package', () => {
  function entered(options: {
    bins: string[];
    bin: Record<string, string>;
    execPath?: string;
    args: string[];
  }): string {
    const dir = ownDir();
    inOwnFolder(commandOf('npx', 'docs'), dir);
    const modules = tempDir('entry-');
    const bins = join(modules, 'node_modules/.bin');
    for (const name of options.bins) {
      program(join(bins, name), `#!/bin/sh\necho "${name} $PWD $*"\n`);
    }
    mkdirSync(join(modules, 'node_modules/@docs/mcp'), { recursive: true });
    writeFileSync(
      join(modules, 'node_modules/@docs/mcp/package.json'),
      JSON.stringify({ bin: options.bin }, null, 2),
    );
    return execFileSync(join(dir, 'server-entry.sh'), options.args, {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        PATH: `${bins}:/usr/bin:/bin`,
        GENIRO_MCP_FOLDER: '/',
        npm_execpath: options.execPath ?? '/opt/pnpm.cjs',
      },
    }).trim();
  }

  it.each([
    ['its own name', ['mcp', 'other'], ['@docs/mcp@1.0.0', 'a'], 'mcp / a'],
    [
      'its only program',
      ['docs-server'],
      ['@docs/mcp', 'a'],
      'docs-server / a',
    ],
    ['a named program', ['mcp', 'other'], ['-', 'other', 'a'], 'other / a'],
  ])('is the program of %s', (_name, bins, args, printed) => {
    expect(entered({ bins, bin: {}, args })).toBe(printed);
  });

  it('is the first program the package lists, for bun, and no guess for pnpm', () => {
    const given = {
      bins: ['alpha', 'zeta'],
      bin: { zeta: 'z.js', alpha: 'a.js' },
      args: ['@docs/mcp@1.0.0'],
    };

    expect(entered({ ...given, execPath: '/opt/bin/bun' })).toBe('zeta /');
    expect(() => entered(given)).toThrow('name one of: alpha zeta');
  });
});

describe('the settings of a server bun runs', () => {
  const PRINT = `printf '%s\\n' "$PWD" "$BUN_OPTIONS" "$GENIRO_BUN_OPTIONS"`;

  /** The folder and the bun settings a package's program is started with. */
  function settings(
    dir: string,
    script: 'server-entry.sh' | 'server-shell.sh',
    programText: string,
    options: { nodeIsBun?: boolean; env?: Record<string, string> } = {},
  ): string[] {
    inOwnFolder(commandOf('npx', 'docs'), dir);
    const bins = realpathSync(tempDir('bins-'));
    program(join(bins, 'docs'), programText);
    program(join(bins, 'bun'), `#!/bin/sh\n${PRINT}\n`);
    if (options.nodeIsBun === true) {
      symlinkSync(join(bins, 'bun'), join(bins, 'node'));
    } else {
      program(join(bins, 'node'), `#!/bin/sh\n${PRINT}\n`);
    }
    return execFileSync(
      join(dir, script),
      script === 'server-entry.sh' ? ['docs'] : ['-c', "'docs' 'a b'"],
      {
        cwd: dir,
        encoding: 'utf8',
        env: {
          PATH: `${bins}:/usr/bin:/bin`,
          GENIRO_MCP_FOLDER: '/',
          npm_lifecycle_event: 'npx',
          ...options.env,
        },
      },
    ).split('\n');
  }

  const given = (dir: string): string =>
    `"--config=${join(dir, 'bunfig.toml')}" "--preload=${join(dir, 'server-bun.js')}"`;

  describe.each(['server-entry.sh', 'server-shell.sh'] as const)(
    'started by %s',
    (script) => {
      it.each([
        ['a program written for bun', '#!/usr/bin/env bun\n', false],
        [
          'a pnpm program written for bun',
          '#!/bin/sh\n  exec bun  "$0" "$@"\n',
          false,
        ],
        ['bun in the place of node', '#!/usr/bin/env node\n', true],
      ])('are Geniro’s for %s', (_name, text, nodeIsBun) => {
        const dir = join(realpathSync(tempDir("it's own-")), 'npx');

        expect(settings(dir, script, text, { nodeIsBun })).toEqual([
          '/',
          given(dir),
          '',
          '',
        ]);
      });

      it.each([
        ['a program node runs', '#!/usr/bin/env node\n'],
        ['a program that names bun', `#!/bin/sh\n# exec bun\n${PRINT}\n`],
      ])('are left alone for %s', (_name, text) => {
        const env = { BUN_OPTIONS: '--smol' };

        expect(settings(ownDir(), script, text, { env })).toEqual([
          '/',
          '--smol',
          '',
          '',
        ]);
      });

      it('keep the options the server’s file gives bun', () => {
        const dir = join(realpathSync(tempDir('own-')), 'npx');
        const env = { BUN_OPTIONS: '--smol' };

        expect(settings(dir, script, '#!/usr/bin/env bun\n', { env })).toEqual([
          '/',
          `${given(dir)} --smol`,
          '--smol',
          '',
        ]);
      });
    },
  );

  it.each([
    ['none of its own', undefined, 'undefined undefined'],
    ['its own', '--smol', '--smol undefined'],
  ])('are gone from the server once it runs, with %s', (_name, own, left) => {
    const dir = ownDir();
    inOwnFolder(commandOf('npx', 'docs'), dir);
    const print = `require(${JSON.stringify(join(dir, 'server-bun.js'))});console.log(process.env.BUN_OPTIONS, process.env.GENIRO_BUN_OPTIONS)`;

    expect(
      execFileSync('node', ['-e', print], {
        encoding: 'utf8',
        env: {
          PATH: process.env.PATH,
          BUN_OPTIONS: '--config=x',
          ...(own === undefined ? {} : { GENIRO_BUN_OPTIONS: own }),
        },
      }).trim(),
    ).toBe(left);
  });
});
