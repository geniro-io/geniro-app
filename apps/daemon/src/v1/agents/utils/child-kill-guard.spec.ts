import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

import { spyOnLogger } from '../../../__tests__/spy-on-logger';
import {
  installChildKillGuard,
  KILL_GUARD_MARKER_FILE,
  KILL_GUARD_USER_BASH_ENV_ENV,
  KILL_GUARD_USER_ZDOTDIR_ENV,
  killGuardFiles,
  REAL_KILLS,
  withChildKillGuard,
  writeKillGuard,
} from './child-kill-guard';
import { codeAccountEnv, codeAccountFiles } from './code-account-env';
import { commandShellLine } from './command-shell';

// Every kill these specs let through lands in a recorder: the guard is
// generated with it in place of both the builtin and /bin/kill, each shell
// runs with its kill builtin disabled, and PATH holds nothing but the guard's
// shim and a few tools — so a broken guard can signal nothing. The process
// table is a stub too, so no real system process is ever looked up, let alone
// signalled.

const ZSH = '/bin/zsh';
const BASH = '/bin/bash';
const RECORDER_EXIT = 7;

const root = mkdtempSync(join(tmpdir(), 'kill-guard-spec-'));
const guardDir = join(root, 'Application Support', "it's guard");
const recorder = join(root, 'recorder.sh');
const recorded = join(root, 'recorded.log');
const tools = join(root, 'tools');
const home = join(root, 'home');
const stubPs = join(root, 'ps-stub.sh');
const psCalls = join(root, 'ps-calls.log');
const kills = { builtin: [recorder], external: recorder, ps: stubPs };

const PROCESS_TABLE: Record<number, string> = {
  394: '/usr/sbin/securityd',
  677: '/usr/libexec/secd',
  845: '/System/Library/CoreServices/Dock.app/Contents/MacOS/Dock',
  1200: '/sbin/launchd',
  1300: '/Library/Apple/System/Library/CoreServices/XProtect.app/Contents/MacOS/XProtectRemediator',
  7001: '/System/Library/Frameworks/Security.framework/Versions/A/MachServices/SecurityAgent.bundle/Contents/MacOS/SecurityAgent',
  30001: 'node',
  30002: '/Users/someone/System/tool',
  30003: '/Applications/Thing.app/Contents/MacOS/Thing',
  30004:
    '/System/Library/CoreServices/Keychain Circle Notification.app/Contents/MacOS/Keychain Circle Notification',
  30010: 'node',
  30011: '/usr/sbin/system_profiler',
  8001: '/System/Applications/TextEdit.app/Contents/MacOS/TextEdit',
  31001: '/usr/sbin/lsof',
  31002: '/usr/sbin/lsof',
  31003: '/usr/sbin/netstat',
};

/** Parent and process group; every other PID is launchd's child leading its own group. */
const STARTED_BY: Record<number, [parent: number, group: number]> = {
  31001: [900, 900],
  31002: [1, 900],
  31003: [900, 31003],
};

/** Answers for the PIDs asked, and fails whole on one too large, as ps does. */
function processTableScript(): string {
  const rows = Object.entries(PROCESS_TABLE).map(([pid, path]) => {
    const [parent, group] = STARTED_BY[Number(pid)] ?? [1, Number(pid)];
    return `    ${pid}) row ${pid} ${parent} ${group} '${path}' ;;`;
  });
  return [
    '#!/bin/sh',
    `printf '%s\\n' "$*" >> '${psCalls}'`,
    'for arg in "$@"; do list=$arg; done',
    'row() {',
    `  case "$columns" in *ppid=*) printf '%5s %5s %5s %s\\n' "$@" ;; *) printf '%5s %s\\n' "$1" "$4" ;; esac`,
    '}',
    'columns=$*',
    'case ",$list," in',
    '  *[0-9][0-9][0-9][0-9][0-9][0-9]*) echo "ps: process id too large" >&2; exit 1 ;;',
    'esac',
    'IFS=,',
    'for pid in $list; do',
    '  case "$pid" in',
    ...rows,
    '  esac',
    'done',
    '',
  ].join('\n');
}

const lookups = (): string[] =>
  existsSync(psCalls) ? readFileSync(psCalls, 'utf8').trim().split('\n') : [];

function toolPath(name: string): string {
  const found = ['/usr/bin', '/bin']
    .map((dir) => join(dir, name))
    .find((path) => existsSync(path));
  if (found === undefined) {
    throw new Error(`${name} is missing: the kill guard spec needs it`);
  }
  return found;
}

/** zsh as `sh.run` and a monitor start it. */
const COMMAND_ZSH = 'zsh for an agent command';
const SAFE_PREAMBLE = {
  zsh: 'disable kill 2>/dev/null; ',
  [COMMAND_ZSH]: 'disable kill 2>/dev/null; ',
  bash: 'enable -n kill; ',
} as const;
type Shell = keyof typeof SAFE_PREAMBLE;
const SHELL_BINARY: Record<Shell, string> = {
  zsh: ZSH,
  [COMMAND_ZSH]: ZSH,
  bash: BASH,
};
const GUARDED_SHELLS = ['zsh', COMMAND_ZSH, 'bash'] as const;

let uninstall: () => void = () => undefined;

beforeAll(() => {
  for (const binary of [ZSH, BASH]) {
    if (!existsSync(binary)) {
      throw new Error(
        `${binary} is missing: the kill guard spec runs real shells`,
      );
    }
  }
  mkdirSync(tools, { recursive: true });
  mkdirSync(home, { recursive: true });
  for (const name of ['xargs', 'env', 'cat']) {
    symlinkSync(toolPath(name), join(tools, name));
  }
  writeFileSync(
    recorder,
    `#!/bin/sh\nprintf '%s\\n' "$*" >> '${recorded}'\nexit ${RECORDER_EXIT}\n`,
    { mode: 0o755 },
  );
  writeFileSync(stubPs, processTableScript(), { mode: 0o755 });
});

afterEach(() => {
  uninstall();
  rmSync(recorded, { force: true });
  rmSync(psCalls, { force: true });
});

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

function guardedEnv(extra: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  uninstall();
  uninstall = installChildKillGuard(guardDir, kills);
  return withChildKillGuard({ HOME: home, PATH: tools, ...extra });
}

function run(
  shell: Shell,
  line: string,
  options: { env?: NodeJS.ProcessEnv; flags?: string[]; safe?: boolean } = {},
): { status: number | null; stdout: string; stderr: string } {
  const whole = (options.safe === false ? '' : SAFE_PREAMBLE[shell]) + line;
  const result = spawnSync(
    SHELL_BINARY[shell],
    [
      ...(options.flags ?? ['-c']),
      shell === COMMAND_ZSH ? commandShellLine(whole, ZSH) : whole,
    ],
    {
      env: options.env ?? guardedEnv(),
      encoding: 'utf8',
      timeout: 10_000,
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );
  return {
    status: result.status,
    stdout: result.stdout,
    stderr: result.stderr,
  };
}

function recordedCalls(): string[] {
  return existsSync(recorded)
    ? readFileSync(recorded, 'utf8').trim().split('\n')
    : [];
}

const targets = (count: number): string =>
  Array.from({ length: count }, (_, i) => String(20000 + i)).join(' ');

describe.each(GUARDED_SHELLS)('kill guard in %s -c', (shell) => {
  beforeAll(() => {
    const line =
      shell === 'bash' ? 'type -a kill' : 'whence -ap kill; whence -w kill';
    const reach = run(shell, line);
    expect(reach.status).toBe(0);
    const lines = reach.stdout.trim().split('\n');
    if (shell !== 'bash') {
      expect(lines).toEqual([join(guardDir, 'bin', 'kill'), 'kill: function']);
    } else {
      expect(lines[0]).toBe('kill is a function');
      expect(lines.at(-1)).toBe(`kill is ${join(guardDir, 'bin', 'kill')}`);
      expect(reach.stdout).toContain(recorder);
      expect(reach.stdout).not.toContain('shell builtin');
      expect(lines.filter((l) => l.startsWith('kill is /'))).toEqual([
        `kill is ${join(guardDir, 'bin', 'kill')}`,
      ]);
    }
  });

  it.each([
    ['kill -9 1', 'target 1 is launchd'],
    ['kill -KILL -1', 'target -1 signals every process you own'],
    ['kill -- -1', 'target -1 signals every process you own'],
    ['kill -s KILL -- -1', 'target -1 signals every process you own'],
    ['kill -n 9 -1', 'target -1 signals every process you own'],
    ['kill -9 -- 1', 'target 1 is launchd'],
    ['kill -- 0', "target 0 signals this shell's whole process group"],
    ['kill -9 -0', "target -0 signals this shell's whole process group"],
    ['kill 0', "target 0 signals this shell's whole process group"],
    ['kill -s KILL 01', 'target 01 is launchd'],
    ['kill -9 +1', 'target +1 is launchd'],
    ['kill -9 -01', 'target -01 signals every process you own'],
    ['l=$(printf "%s\\n" 105 1 200); kill -KILL $l', 'target 1 is launchd'],
    ['l="105 1 200"; kill -KILL "$l"', 'target 1 is launchd'],
    [`kill -9 ${targets(61)}`, '61 targets in one kill (limit 60)'],
    [`l="${targets(61)}"; kill -9 $l`, '61 targets in one kill (limit 60)'],
    ['command kill -9 1', 'target 1 is launchd'],
    ['printf "105\\n1\\n" | xargs kill -9', 'target 1 is launchd'],
    ['env kill -9 -1', 'target -1 signals every process you own'],
  ])('refuses %s before anything is signalled', (line, reason) => {
    const result = run(shell, line);

    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain(`geniro: refused kill: ${reason}`);
    expect(recordedCalls()).toEqual([]);
  });

  it.each([
    [`kill -9 ${targets(60)}`, `-9 ${targets(60)}`],
    ['kill -TERM 23456', '-TERM 23456'],
    ['kill -9 -23456', '-9 -23456'],
    ['kill %1', '%1'],
    ['kill -l', '-l'],
    ['kill -L', '-L'],
    ['kill -1 23456', '-1 23456'],
    ['kill -0 1', '-0 1'],
    ['kill -s 0 -1', '-s 0 -1'],
    [`kill -0 ${targets(61)}`, `-0 ${targets(61)}`],
    ['command kill -TERM 23456', '-TERM 23456'],
  ])('passes %s through unchanged, exit status included', (line, args) => {
    const result = run(shell, line);

    expect(result.status).toBe(RECORDER_EXIT);
    expect(result.stderr).toBe('');
    expect(recordedCalls()).toEqual([args]);
  });

  it('passes a short list from xargs through to the external kill', () => {
    const result = run(shell, 'printf "23456\\n" | xargs kill -TERM');

    expect(result.status).not.toBe(0);
    expect(result.stderr).toBe('');
    expect(recordedCalls()).toEqual(['-TERM 23456']);
  });

  it.each([
    ['pkill -f "gh pr view"', 'pkill'],
    ['pkill -TERM -P 23456', 'pkill'],
    ['command pkill -9 node', 'pkill'],
    ['env pkill -f vite', 'pkill'],
    ['printf "vite\\n" | xargs pkill -f', 'pkill'],
    ['killall node', 'killall'],
    ['killall -9 -u "$USER" node', 'killall'],
  ])('refuses %s by name before any program could signal', (line, program) => {
    const result = run(shell, line);

    // GNU xargs exits 123 when its command fails, BSD xargs exits 1.
    expect(line.includes('xargs ') ? [1, 123] : [1]).toContain(result.status);
    expect(result.stderr).toContain(
      `geniro: refused kill: ${program} picks processes by name or command line`,
    );
    expect(recordedCalls()).toEqual([]);
  });

  it.each(['pkill', 'killall'])(
    'resolves %s to the guard before any other program on PATH',
    (program) => {
      const result = run(shell, `command -v ${program}`);

      expect(result.stdout.trim()).toBe(join(guardDir, 'bin', program));
    },
  );
});

it.each([COMMAND_ZSH, 'bash'] as const)(
  'refuses PID 1 among the words a variable is split into, in %s',
  (shell) => {
    const result = run(shell, 'a="-9 23456 1"; kill $a');

    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain(
      'geniro: refused kill: target 1 is launchd',
    );
    expect(recordedCalls()).toEqual([]);
  },
);

describe.each(GUARDED_SHELLS)(
  'kill guard on macOS system processes in %s -c',
  (shell) => {
    it.each([
      ['kill -9 7001', 7001],
      ['kill -KILL 394', 394],
      ['kill -s KILL 677', 677],
      ['kill -TERM 845', 845],
      ['kill 1200', 1200],
      ['kill -HUP 1300', 1300],
      ['kill 30004', 30004],
      ['kill 8001', 8001],
      ['kill 31001 394', 394],
      ['kill -9 394 31001', 394],
      ['kill -- -394', 394],
      ['kill -9 -7001', 7001],
      ['kill -9 30001 7001', 7001],
      ['kill 99999999999 7001', 7001],
      ['l="30001 7001"; kill -STOP $l', 7001],
      ['command kill -9 7001', 7001],
      ['printf "7001\\n" | xargs kill -9', 7001],
    ])('refuses %s before anything is signalled', (line, pid) => {
      const result = run(shell, line);

      expect(result.status).not.toBe(0);
      expect(result.stderr).toContain(
        `geniro: refused kill: PID ${pid} is ${PROCESS_TABLE[pid]}, a macOS system process`,
      );
      expect(recordedCalls()).toEqual([]);
    });

    it.each([
      ['kill -TERM 30001', '-TERM 30001'],
      ['kill -9 30002', '-9 30002'],
      ['kill -9 30003', '-9 30003'],
      ['kill -- -30010', '-- -30010'],
      ['kill 4242', '4242'],
      ['kill -TERM 31001', '-TERM 31001'],
      ['kill -9 31002', '-9 31002'],
      ['kill 31003', '31003'],
      ['kill -- -31003', '-- -31003'],
    ])('passes %s through unchanged', (line, args) => {
      const result = run(shell, line);

      expect(result.status).toBe(RECORDER_EXIT);
      expect(result.stderr).toBe('');
      expect(recordedCalls()).toEqual([args]);
    });

    it.each([
      ['kill -0 7001', '-0 7001'],
      ['kill -s 0 394', '-s 0 394'],
      ['kill -l', '-l'],
      ['kill %1', '%1'],
    ])('passes %s through without reading the process table', (line, args) => {
      const result = run(shell, line);

      expect(result.status).toBe(RECORDER_EXIT);
      expect(recordedCalls()).toEqual([args]);
      expect(lookups()).toEqual([]);
    });

    it('reads the table once, for the targets named', () => {
      run(shell, 'kill -TERM 30001 -30010');

      expect(lookups()).toEqual([
        '-ww -o pid=,ppid=,pgid=,comm= -p 30001,30010',
      ]);
    });

    it.each([
      ['fails', '#!/bin/sh\necho "ps: Operation not permitted" >&2\nexit 1\n'],
      ['cannot be run', null],
    ])(
      'lets a kill through, quietly, when the process table %s',
      (_, script) => {
        const ps = join(root, 'broken-ps');
        rmSync(ps, { force: true });
        if (script !== null) {
          writeFileSync(ps, script, { mode: 0o755 });
        }
        uninstall();
        uninstall = installChildKillGuard(guardDir, { ...kills, ps });

        const result = run(shell, 'kill -TERM 30001', {
          env: withChildKillGuard({ HOME: home, PATH: tools }),
        });

        expect(result.status).toBe(RECORDER_EXIT);
        expect(result.stderr).toBe('');
        expect(recordedCalls()).toEqual(['-TERM 30001']);
      },
    );
  },
);

// Darwin only: ps reports argv0 on macOS, the executable's name on Linux.
describe.runIf(process.platform === 'darwin')(
  'kill guard with the real process table',
  () => {
    const parentAndName = (pid: number): string[] =>
      spawnSync('/bin/ps', ['-o', 'ppid=,comm=', '-p', String(pid)], {
        encoding: 'utf8',
      })
        .stdout.trim()
        .split(/\s+/);

    // An orphan is outside this suite's tree, so it is never signalled and ends by itself.
    async function startStandin(
      argv0: string,
      as: 'job' | 'child' | 'orphan',
    ): Promise<{ pid: number; end: () => void }> {
      if (as === 'child') {
        const child = spawn('/bin/sleep', ['20'], { argv0, stdio: 'ignore' });
        await once(child, 'spawn');
        return { pid: child.pid ?? 0, end: () => child.kill('SIGKILL') };
      }
      const jobControl = as === 'job' ? 'set -m; ' : '';
      const launched = spawnSync(
        BASH,
        [
          '-c',
          `${jobControl}(exec -a ${argv0} /bin/sleep 20) >/dev/null 2>&1 & echo $!`,
        ],
        { encoding: 'utf8', env: {} },
      );
      const pid = Number(launched.stdout.trim());
      await vi.waitFor(() => expect(parentAndName(pid)).toEqual(['1', argv0]));
      return { pid, end: () => undefined };
    }

    it.each([
      ['/usr/libexec/geniro-standin', 'job', false],
      ['geniro-standin', 'job', true],
      ['/usr/sbin/geniro-standin', 'child', true],
      ['/usr/sbin/geniro-standin', 'orphan', true],
    ] as const)('judges %s started as: %s', async (argv0, as, passes) => {
      const { pid, end } = await startStandin(argv0, as);
      try {
        uninstall();
        uninstall = installChildKillGuard(guardDir, {
          ...kills,
          ps: REAL_KILLS.ps,
        });

        const result = run('zsh', `kill -TERM ${pid}`, {
          env: withChildKillGuard({ HOME: home, PATH: tools }),
        });

        expect(recordedCalls()).toEqual(passes ? [`-TERM ${pid}`] : []);
        expect(result.stderr.includes('a macOS system process')).toBe(!passes);
      } finally {
        end();
      }
    });
  },
);

describe('kill guard in login shells', () => {
  it.each(['zsh', 'bash'] as const)(
    '%s -l refuses pkill by name before any program could signal',
    (shell) => {
      const result = run(
        shell,
        'pkill -0 -f geniro-kill-guard-spec-no-such-process-5f1c',
        { flags: ['-l', '-c'], safe: false },
      );

      expect(result.status).toBe(1);
      expect(result.stderr).toContain('geniro: refused kill: pkill');
    },
  );

  it.each([
    [
      'zsh',
      '[[ $functions[kill] == *kill-check* ]] && print guarded || print unguarded; print -r -- $path[1]',
      'guarded',
    ],
    ['bash', 'type -t kill; printf "%s\\n" "${PATH%%:*}"', 'function'],
  ] as const)(
    '%s -l still resolves kill to the guard with its shim first on PATH',
    (shell, line, kind) => {
      const result = run(shell, line, { flags: ['-l', '-c'], safe: false });

      expect(result.status).toBe(0);
      expect(result.stdout.trim().split('\n')).toEqual([
        kind,
        join(guardDir, 'bin'),
      ]);
    },
  );
});

describe("the user's own startup files", () => {
  const userConfig = join(home, 'config');

  beforeAll(() => {
    mkdirSync(userConfig, { recursive: true });
    writeFileSync(
      join(home, '.zshenv'),
      'export SEEN_ZDOTDIR="$ZDOTDIR"\nexport FROM_USER_ZSHENV=1\n',
    );
    writeFileSync(join(home, '.zprofile'), 'export FROM_USER_ZPROFILE=1\n');
    writeFileSync(join(userConfig, '.zshenv'), 'export FROM_CONFIG_ZSHENV=1\n');
    writeFileSync(
      join(userConfig, '.zprofile'),
      'export FROM_CONFIG_ZPROFILE=1\nkill() { echo user-kill; }\n',
    );
    writeFileSync(join(home, 'bash-env'), 'export FROM_USER_BASH_ENV=1\n');
  });

  it("sources the user's .zshenv and .zprofile under the user's own ZDOTDIR", () => {
    const result = run(
      'zsh',
      'print -r -- "$FROM_USER_ZSHENV $FROM_USER_ZPROFILE $SEEN_ZDOTDIR"; [[ $functions[kill] == *kill-check* ]] && print guarded || print unguarded',
      { flags: ['-l', '-c'], safe: false },
    );

    expect(result.stdout.trim().split('\n')).toEqual([
      `1 1 ${home}`,
      'guarded',
    ]);
  });

  it("follows a ZDOTDIR the user's own environment names, and guards again after the user's own kill", () => {
    const env = guardedEnv({ ZDOTDIR: userConfig });

    const result = run(
      'zsh',
      'print -r -- "$FROM_CONFIG_ZSHENV $FROM_CONFIG_ZPROFILE $ZDOTDIR"; [[ $functions[kill] == *kill-check* ]] && print guarded || print unguarded',
      { env, flags: ['-l', '-c'], safe: false },
    );

    expect(env[KILL_GUARD_USER_ZDOTDIR_ENV]).toBe(userConfig);
    expect(result.stdout.trim().split('\n')).toEqual([
      `1 1 ${guardDir}`,
      'guarded',
    ]);
  });

  it.each([
    ['zsh', ['-c']],
    ['bash', ['-c']],
    ['bash', ['-l', '-c']],
  ] as const)(
    "keeps the project's GitHub account when the user's own %s %j files set up another one, and refuses once it is signed out",
    (kind, flags) => {
      const theirs = join(root, 'their-tools');
      const gh = join(root, 'checked-gh');
      const token = join(root, 'token-of-work');
      const folder = join(root, 'accounts', 'work');
      mkdirSync(theirs, { recursive: true });
      mkdirSync(join(folder, 'bin'), { recursive: true });
      const program = { mode: 0o755 };
      writeFileSync(
        join(theirs, 'gh'),
        '#!/bin/sh\nprintf "their gh, %s" "$GH_TOKEN"\n',
        program,
      );
      writeFileSync(
        gh,
        `#!/bin/sh\nif [ "$2" = token ]; then [ -e '${token}' ] || { echo 'no oauth token found for github.com' >&2; exit 1; }; exit; fi\nprintf '%s|%s|%s|%s' "$GH_CONFIG_DIR" "$GH_PATH" "$GH_TOKEN" "$GITHUB_TOKEN"\n`,
        program,
      );
      writeFileSync(token, '');
      for (const [name, text] of Object.entries(
        codeAccountFiles(
          { login: 'work', folder },
          { gh, usable: true, keychainWaitMs: 60_000 },
        ),
      )) {
        writeFileSync(join(folder, name), text, program);
      }
      const startup = [
        'export GH_TOKEN=theirs GITHUB_TOKEN=theirs GH_CONFIG_DIR=/theirs GH_PATH=/theirs/gh',
        'export GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=user.name GIT_CONFIG_VALUE_0=Sam',
        `export PATH='${theirs}':"$PATH"`,
        '',
      ].join('\n');
      const files = [
        join(home, '.zshenv'),
        join(home, '.bash_profile'),
        join(home, 'bash-token-env'),
      ];
      for (const path of files) {
        writeFileSync(path, startup);
      }
      const shell = (line: string, account: Record<string, string>) =>
        run(kind, line, {
          env: guardedEnv({
            BASH_ENV: join(home, 'bash-token-env'),
            ...account,
          }),
          flags: [...flags],
          safe: false,
        });
      const work = codeAccountEnv({ folder }, {});
      const git = toolPath('git');
      try {
        for (const program of ['gh', `'${gh}'`]) {
          expect(shell(`${program} api user`, work).stdout).toBe(
            `${folder}|${folder}/bin/gh||`,
          );
        }
        expect(
          shell(
            `${git} config user.name; ${git} ls-remote --get-url ssh://git@github.com:22/acme/app`,
            work,
          ).stdout.split('\n'),
        ).toEqual(['Sam', 'https://github.com/acme/app', '']);
        expect(shell('gh api user', {}).stdout).toBe('their gh, theirs');

        rmSync(token);
        const refused = shell('gh api user', work);
        expect(refused.stdout).toBe('');
        expect(refused.stderr).toContain('work is signed out');
        expect(refused.status).toBe(1);
      } finally {
        rmSync(join(home, '.bash_profile'));
        writeFileSync(
          join(home, '.zshenv'),
          'export SEEN_ZDOTDIR="$ZDOTDIR"\nexport FROM_USER_ZSHENV=1\n',
        );
      }
    },
  );

  it("follows a ZDOTDIR the user's .zshenv moves to", () => {
    writeFileSync(join(home, '.zshenv'), `export ZDOTDIR='${userConfig}'\n`);
    try {
      const result = run(
        'zsh',
        'print -r -- "$FROM_CONFIG_ZPROFILE"; [[ $functions[kill] == *kill-check* ]] && print guarded || print unguarded',
        { flags: ['-l', '-c'], safe: false },
      );

      expect(result.stdout.trim().split('\n')).toEqual(['1', 'guarded']);
    } finally {
      writeFileSync(
        join(home, '.zshenv'),
        'export SEEN_ZDOTDIR="$ZDOTDIR"\nexport FROM_USER_ZSHENV=1\n',
      );
    }
  });

  it("sources the user's own BASH_ENV first", () => {
    const env = guardedEnv({ BASH_ENV: join(home, 'bash-env') });

    const result = run('bash', 'echo "$FROM_USER_BASH_ENV"; type -t kill', {
      env,
      safe: false,
    });

    expect(env[KILL_GUARD_USER_BASH_ENV_ENV]).toBe(join(home, 'bash-env'));
    expect(result.stdout.trim().split('\n')).toEqual(['1', 'function']);
  });
});

describe('a guard inside a guard', () => {
  const outerDir = join(root, 'outer guard');

  beforeAll(() => {
    writeKillGuard(outerDir, kills);
  });

  it("never records another guard as the user's ZDOTDIR or BASH_ENV", () => {
    const env = guardedEnv({
      ZDOTDIR: outerDir,
      BASH_ENV: join(outerDir, 'bash-env'),
      [KILL_GUARD_USER_ZDOTDIR_ENV]: join(home, 'config'),
    });

    expect(env.ZDOTDIR).toBe(guardDir);
    expect(env.BASH_ENV).toBe(join(guardDir, 'bash-env'));
    expect(env[KILL_GUARD_USER_ZDOTDIR_ENV]).toBe(join(home, 'config'));
    expect(KILL_GUARD_USER_BASH_ENV_ENV in env).toBe(false);
  });

  it.each([
    ['its own folder', () => guardDir],
    ['another guard', () => outerDir],
  ])('falls back to HOME when the carried ZDOTDIR is %s', (_, carried) => {
    const env = {
      ...guardedEnv(),
      [KILL_GUARD_USER_ZDOTDIR_ENV]: carried(),
      [KILL_GUARD_USER_BASH_ENV_ENV]: join(carried(), 'bash-env'),
    };

    const zsh = run(
      'zsh',
      'print -r -- "$FROM_USER_ZSHENV"; [[ $functions[kill] == *kill-check* ]] && print guarded || print unguarded',
      {
        env,
        safe: false,
      },
    );
    const bash = run('bash', 'type -t kill', { env, safe: false });

    expect(zsh.stdout.trim().split('\n')).toEqual(['1', 'guarded']);
    expect(bash.stdout.trim()).toBe('function');
  });
});

describe('the installed guard', () => {
  it('is rewritten by the next child env when its folder is removed', () => {
    guardedEnv();
    rmSync(guardDir, { recursive: true, force: true });

    const env = withChildKillGuard({ HOME: home, PATH: tools });

    expect(env.ZDOTDIR).toBe(guardDir);
    for (const name of Object.keys(killGuardFiles(guardDir, kills))) {
      expect(existsSync(join(guardDir, name))).toBe(true);
    }
    expect(existsSync(join(guardDir, KILL_GUARD_MARKER_FILE))).toBe(true);
  });

  it('adds nothing once uninstalled', () => {
    guardedEnv();
    uninstall();

    const env = withChildKillGuard({ HOME: home, PATH: tools });

    expect(env).toEqual({ HOME: home, PATH: tools });
  });

  it('leaves PATH unset when the child had none', () => {
    guardedEnv();

    const env = withChildKillGuard({ HOME: home });

    expect(env.ZDOTDIR).toBe(guardDir);
    expect('PATH' in env).toBe(false);
  });

  it('leaves the env as it was when the guard cannot be written', () => {
    const plainFile = join(root, 'plain-file');
    writeFileSync(plainFile, '');
    uninstall = installChildKillGuard(join(plainFile, 'guard'), kills);

    const env = withChildKillGuard({ HOME: home, PATH: tools });

    expect(env).toEqual({ HOME: home, PATH: tools });
  });

  it('starts nothing under a chosen GitHub account when the guard cannot be written', () => {
    const plainFile = join(root, 'plain-file');
    writeFileSync(plainFile, '');
    uninstall = installChildKillGuard(join(plainFile, 'guard'), kills);

    expect(() =>
      withChildKillGuard({
        PATH: tools,
        ...codeAccountEnv({ folder: join(root, 'accounts', 'work') }, {}),
      }),
    ).toThrow('was not started');
  });

  it('leaves the env as it was, warning once, when a removed guard cannot be rewritten', () => {
    guardedEnv();
    rmSync(guardDir, { recursive: true, force: true });
    writeFileSync(guardDir, '');
    const warn = spyOnLogger('KillGuard');
    try {
      const first = withChildKillGuard({ HOME: home, PATH: tools });
      const second = withChildKillGuard({ HOME: home, PATH: tools });

      expect(first).toEqual({ HOME: home, PATH: tools });
      expect(second).toEqual({ HOME: home, PATH: tools });
      expect(warn).toHaveBeenCalledTimes(1);
    } finally {
      rmSync(guardDir, { force: true });
    }
  });

  it('hands a passing kill to the shell builtin and to /bin/kill in production', () => {
    const files = killGuardFiles(guardDir, REAL_KILLS);

    expect(existsSync('/bin/kill')).toBe(true);
    expect(files['bin/kill']?.content).toContain(`exec '/bin/kill' "$@"`);
    for (const name of ['kill-guard.zsh', 'bash-env']) {
      expect(files[name]?.content).toContain(
        `|| return 1; 'builtin' 'kill' "$@"`,
      );
    }
    expect(files['kill-check']?.content).toContain(
      `'/bin/ps' -ww -o pid=,ppid=,pgid=,comm= -p`,
    );
  });
});
