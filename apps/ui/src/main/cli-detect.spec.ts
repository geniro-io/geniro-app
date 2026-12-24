import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import type * as nodeFsModule from 'node:fs';
import type { PathLike } from 'node:fs';
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir, userInfo } from 'node:os';
import { isAbsolute, join, sep } from 'node:path';
import { PassThrough, Writable } from 'node:stream';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  CLI_KINDS,
  type CliDetection,
  DEFAULT_SETTINGS,
  type Settings,
} from '../shared/contracts';
import { AGENT_DESCRIPTORS } from './agents/agent-descriptors';
// The production sentence, not a copy of it: a spec that spelled its own would
// pass while the card said something else.
import { CLAUDE_DESCRIPTOR } from './agents/claude';
import { CLI_PROBE_CONCURRENCY } from './cli-probe-gate';
import { ALL_AGENT_ENV_KEYS } from './probe-env';

const mocks = vi.hoisted(() => ({
  execFile: vi.fn(),
  spawn: vi.fn(),
  sandbox: { root: '' },
  /** Every candidate path the module handed to accessSync (its X_OK probes). */
  probed: [] as string[],
  /** Every (path, args) pair execFile was actually invoked with. */
  calls: [] as {
    path: string;
    args: string[];
    options?: { env?: NodeJS.ProcessEnv };
  }[],
}));

vi.mock('node:child_process', () => ({
  execFile: mocks.execFile,
  spawn: mocks.spawn,
}));

// accessSync is fenced into the per-test sandbox: WELL_KNOWN_DIRS points at the
// real host (~/.local/bin, /opt/homebrew/bin, …) where a dev machine very
// likely HAS a real claude binary — without the fence every "not found"
// assertion would be machine-dependent. Inside the sandbox the REAL accessSync
// runs, so the chmod-executable fixtures are genuinely probed for X_OK.
vi.mock('node:fs', async (importOriginal) => {
  const real = await importOriginal<typeof nodeFsModule>();
  return {
    ...real,
    accessSync: (path: PathLike, mode?: number): void => {
      const candidate = String(path);
      mocks.probed.push(candidate);
      if (mocks.sandbox.root && candidate.startsWith(mocks.sandbox.root)) {
        real.accessSync(path, mode);
        return;
      }
      const err = new Error(
        `ENOENT (outside spec sandbox): ${candidate}`,
      ) as NodeJS.ErrnoException;
      err.code = 'ENOENT';
      throw err;
    },
  };
});

import {
  detectClis,
  readClis,
  runSecurity,
  type SecurityRunner,
} from './cli-detect';

/** claude's own measured reason it cannot be asked about updates. */
const CLAUDE_CHECK_UNAVAILABLE =
  'unavailableReason' in CLAUDE_DESCRIPTOR.latestProbe
    ? CLAUDE_DESCRIPTOR.latestProbe.unavailableReason
    : null;

type ExecFileCallback = (
  err: Error | null,
  result?: { stdout: string; stderr: string },
) => void;

/**
 * Drive every promisified `execFile` call `detectClis` makes — both the
 * `--version` probe and (for a kind whose descriptor has a `loginProbe`) the sign-in
 * probe, distinguished by `args` since both run against the same binary.
 * Under `util.promisify` of a plain mock (no `promisify.custom`), the promise
 * resolves with the first callback value — so success passes the `{ stdout }`
 * object the real execFile's custom promisify contract would produce.
 */
function stubExec(
  handler: (
    file: string,
    args: string[],
  ) => { stdout: string; stderr?: string } | Error,
): void {
  mocks.execFile.mockImplementation(
    (
      file: string,
      args: string[],
      opts: { env?: NodeJS.ProcessEnv } | undefined,
      cb: ExecFileCallback,
    ) => {
      mocks.calls.push({ path: file, args, options: opts });
      const outcome = handler(file, args);
      if (outcome instanceof Error) {
        cb(outcome);
        return;
      }
      cb(null, { stdout: outcome.stdout, stderr: outcome.stderr ?? '' });
    },
  );
}

let root: string;

function sandboxDir(name: string): string {
  const dir = join(root, name);
  mkdirSync(dir, { recursive: true });
  return dir;
}

function fakeBinary(dir: string, name: string, executable = true): string {
  const path = join(dir, name);
  writeFileSync(path, '#!/bin/sh\nexit 0\n');
  // 0o644 clears every execute bit, so access(X_OK) fails even for root.
  chmodSync(path, executable ? 0o755 : 0o644);
  return path;
}

function settingsWith(cliPaths: Settings['cliPaths']): Settings {
  return { ...DEFAULT_SETTINGS, cliPaths };
}

// A probe inherits the shell's environment, so a CLAUDE_CONFIG_DIR exported in
// the developer's terminal would reach the default probe and read as a claude
// directory this spec never named. Taken away for the suite and restored after,
// so the assertions hold in any shell, not only in CI's.
const outerClaudeConfigDir = process.env.CLAUDE_CONFIG_DIR;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'geniro-cli-detect-spec-'));
  mocks.sandbox.root = root;
  mocks.probed.length = 0;
  mocks.calls.length = 0;
  mocks.execFile.mockReset();
  mocks.spawn.mockReset();
  // Keychain reads answer "no such item", so a CLI's own answer stands.
  mocks.spawn.mockImplementation((file: string) =>
    exitingChild(file === 'security' ? 44 : 1),
  );
  delete process.env.CLAUDE_CONFIG_DIR;
});

afterEach(() => {
  vi.unstubAllEnvs();
  if (outerClaudeConfigDir === undefined) {
    delete process.env.CLAUDE_CONFIG_DIR;
  } else {
    process.env.CLAUDE_CONFIG_DIR = outerClaudeConfigDir;
  }
  mocks.sandbox.root = '';
  rmSync(root, { recursive: true, force: true });
});

describe('detectClis', () => {
  it('prefers an executable override over the PATH scan and reports its version', async () => {
    const pathDir = sandboxDir('path-bin');
    fakeBinary(pathDir, 'claude');
    const override = fakeBinary(sandboxDir('override'), 'my-claude');
    vi.stubEnv('PATH', pathDir);
    stubExec((_file, args) =>
      args[0] === '--version'
        ? { stdout: '1.2.3 (Claude Code)\nrelease notes noise\n' }
        : { stdout: '{"loggedIn":true,"authMethod":"claude.ai"}' },
    );

    const [claude, cursor] = await detectClis(
      settingsWith({ claude: override }),
    );

    expect(claude).toEqual({
      kind: 'claude',
      found: true,
      path: override,
      // First stdout line only, trimmed — trailing noise never leaks into it.
      version: '1.2.3 (Claude Code)',
      loggedIn: true,
      // No named configurations in these settings, so none were asked about.
      profileLogins: {},
      // The reply named no account, so there is none to show.
      account: null,
      profileAccounts: {},
      // Nothing was ASKED about updates — claude has no check that stops short
      // of installing — and the card is told why rather than left to render a
      // blank, which would read as "there is no update".
      update: {
        available: null,
        latestVersion: null,
        checkUnavailableReason: CLAUDE_CHECK_UNAVAILABLE,
      },
    });
    expect(mocks.execFile).toHaveBeenCalledWith(
      override,
      ['--version'],
      expect.objectContaining({ timeout: 5000 }),
      expect.any(Function),
    );
    // cursor-agent exists nowhere in the sandbox: not found, never probed.
    expect(cursor).toEqual({
      kind: 'cursor-agent',
      found: false,
      path: null,
      version: null,
      loggedIn: null,
      profileLogins: {},
      account: null,
      profileAccounts: {},
      // A CLI that is not installed is asked nothing, and claims nothing — not
      // even the reason a found claude carries, which would be a second answer
      // to a question the "not found on PATH" line already settled.
      update: {
        available: null,
        latestVersion: null,
        checkUnavailableReason: null,
      },
    });
    // Two calls for the ONE found binary — version and sign-in status. It was
    // one before claude gained a `loginProbe`, so this number is what catches
    // the probe being dropped again. It is still two now that detection also
    // asks about updates, and that is the point: claude's `latestProbe` is an
    // unavailable reason, so it spawns nothing for the answer it declares.
    expect(mocks.execFile).toHaveBeenCalledTimes(2);
  });

  it('reads Cursor as not installed when only Grok Build holds the cursor-agent name', async () => {
    const binDir = sandboxDir('bin');
    const host = fakeBinary(binDir, 'agent-host-2.0.9-macos-aarch64');
    symlinkSync(host, join(binDir, 'cursor-agent'));
    vi.stubEnv('PATH', binDir);
    vi.stubEnv('CURSOR_CONFIG_DIR', sandboxDir('cursor-config'));
    stubExec((_file, args) =>
      args[0] === '--version'
        ? { stdout: '2.0.9\n' }
        : { stdout: '{"isAuthenticated":true}' },
    );

    const [, cursor] = await detectClis(settingsWith({}));

    expect(cursor).toMatchObject({
      found: false,
      version: null,
      loggedIn: null,
    });
  });

  it('explains a Cursor that Cursor itself switched to Grok, without presenting it as installed', async () => {
    const binDir = sandboxDir('bin');
    const host = fakeBinary(binDir, 'agent-host-2.0.9-macos-aarch64');
    symlinkSync(host, join(binDir, 'cursor-agent'));
    const configDir = sandboxDir('cursor-config');
    writeFileSync(
      join(configDir, 'grok-switch.json'),
      '{"schema":1,"state":"active"}',
    );
    vi.stubEnv('PATH', binDir);
    vi.stubEnv('CURSOR_CONFIG_DIR', configDir);
    stubExec(() => ({ stdout: '2.0.9\n' }));

    const [, cursor] = await detectClis(settingsWith({}));

    expect(cursor).toMatchObject({
      found: false,
      version: null,
      notice: { label: 'Switched to Grok' },
    });
    expect(cursor?.notice?.text).toContain(
      '`cursor-agent update --channel cursor`',
    );
  });

  it('finds the real Cursor behind the Grok link, on PATH or past a saved path', async () => {
    const grokDir = sandboxDir('grok-bin');
    const host = fakeBinary(grokDir, 'agent-host-2.0.9-macos-aarch64');
    const link = join(grokDir, 'cursor-agent');
    symlinkSync(host, link);
    const realDir = sandboxDir('real-bin');
    const real = fakeBinary(realDir, 'cursor-agent');
    vi.stubEnv('PATH', [grokDir, realDir].join(':'));
    stubExec(() => ({ stdout: '2026.09.01\n' }));

    const [, fromPath] = await detectClis(settingsWith({}));
    const [, pastPin] = await detectClis(
      settingsWith({ 'cursor-agent': link }),
    );

    expect(fromPath).toMatchObject({ found: true, path: real });
    expect(pastPin).toMatchObject({ found: true, path: real });
    expect(fromPath).not.toHaveProperty('notice');
  });

  it('falls back to the PATH scan when the override is missing or not executable', async () => {
    const pathDir = sandboxDir('path-bin');
    const pathClaude = fakeBinary(pathDir, 'claude');
    const nonExecutable = fakeBinary(sandboxDir('override'), 'claude', false);
    vi.stubEnv('PATH', pathDir);
    stubExec(() => ({ stdout: '2.0.0\n' }));

    const [viaBadMode] = await detectClis(
      settingsWith({ claude: nonExecutable }),
    );
    const [viaMissing] = await detectClis(
      settingsWith({ claude: join(root, 'nowhere', 'claude') }),
    );

    expect(viaBadMode?.found).toBe(true);
    expect(viaBadMode?.path).toBe(pathClaude);
    expect(viaMissing?.path).toBe(pathClaude);
  });

  it('skips empty/relative PATH entries and probes a duplicated dir exactly once', async () => {
    const dupDir = sandboxDir('dup'); // listed three ways below, holds no binaries
    const binDir = sandboxDir('bin');
    const claudePath = fakeBinary(binDir, 'claude');
    // `${dupDir}/.` is a deliberately unnormalized alias of dupDir — resolve()
    // must fold it into the same seen-set entry as the raw duplicates.
    vi.stubEnv(
      'PATH',
      ['', 'relative/bin', dupDir, `${dupDir}/.`, dupDir, binDir].join(':'),
    );
    stubExec(() => ({ stdout: '3.0.0\n' }));

    const [claude] = await detectClis(settingsWith({}));

    expect(claude?.path).toBe(claudePath);
    // De-dup: the same normalized dir, listed 3×, yields ONE probe per kind.
    expect(
      mocks.probed.filter((p) => p === join(dupDir, 'claude')),
    ).toHaveLength(1);
    // Empty + relative entries never yield a candidate: every probe is an
    // absolute path, and none was resolved against the cwd (which is where
    // resolve('') / resolve('relative/bin') would land).
    expect(mocks.probed.every((p) => isAbsolute(p))).toBe(true);
    expect(mocks.probed.some((p) => p.startsWith(process.cwd() + sep))).toBe(
      false,
    );
  });

  it('demotes found to false — keeping the resolved path — when the --version probe fails', async () => {
    const binDir = sandboxDir('bin');
    const claudePath = fakeBinary(binDir, 'claude');
    vi.stubEnv('PATH', binDir);
    stubExec(() =>
      Object.assign(new Error('spawn ETIMEDOUT'), { code: 'ETIMEDOUT' }),
    );

    const [claude] = await detectClis(settingsWith({}));

    expect(claude).toEqual({
      kind: 'claude',
      found: false,
      // The path survives so the UI can show WHICH binary failed to answer.
      path: claudePath,
      version: null,
      loggedIn: null,
      profileLogins: {},
      account: null,
      profileAccounts: {},
      // The update answer is independent of the version probe: it is a fact
      // about the CLI rather than a reading taken from this binary, so a
      // timed-out `--version` does not erase it.
      update: {
        available: null,
        latestVersion: null,
        checkUnavailableReason: CLAUDE_CHECK_UNAVAILABLE,
      },
    });
  });

  describe('sign-in status (claude)', () => {
    /** Version on `--version`, the given auth JSON on `auth status`. */
    function stubClaude(authStdout: string): void {
      stubExec((_file, args) =>
        args[0] === 'auth'
          ? { stdout: authStdout }
          : { stdout: '2.1.227 (Claude Code)\n' },
      );
    }

    it.each([
      { stdout: '{"loggedIn":true,"authMethod":"claude.ai"}', expected: true },
      { stdout: '{"loggedIn":false,"authMethod":"none"}', expected: false },
    ])(
      'reads loggedIn=$expected from the CLI’s own JSON',
      async ({ stdout, expected }) => {
        // This CLI used to be deliberately left without a `loginProbe`, on the
        // belief that it had no such command. It has: both payloads here are
        // verbatim-shaped from real `claude auth status --json` output on
        // 2.1.227 (the second under an empty `CLAUDE_CONFIG_DIR`). The cost of
        // the old reading was that the card could never say "not signed in", so
        // the account control had no state to reflect.
        const binDir = sandboxDir('bin');
        fakeBinary(binDir, 'claude');
        vi.stubEnv('PATH', binDir);
        stubClaude(stdout);

        const [claude] = await detectClis(settingsWith({}));

        expect(claude?.loggedIn).toBe(expected);
      },
    );

    it('names no account for a signed-out profile, even when its reply still carries an address', async () => {
      const binDir = sandboxDir('bin');
      fakeBinary(binDir, 'claude');
      vi.stubEnv('PATH', binDir);
      stubClaude('{"loggedIn":false,"email":"stale@old.com","orgName":"Old"}');

      const [claude] = await detectClis(settingsWith({}));

      expect(claude?.loggedIn).toBe(false);
      expect(claude?.account).toBeNull();
    });

    it('asks with `auth status --json`, not the bare status the sibling CLI uses', async () => {
      // The two CLIs spell this differently — `claude auth status --json` vs
      // `cursor-agent status --format json` — and the table is what keeps them
      // apart. A copy of cursor's entry would exit non-zero here and report
      // `null`, which reads as ready: signed-out would go unsaid.
      const binDir = sandboxDir('bin');
      fakeBinary(binDir, 'claude');
      vi.stubEnv('PATH', binDir);
      stubClaude('{"loggedIn":true}');

      await detectClis(settingsWith({}));

      expect(
        mocks.calls.some(
          (c) =>
            c.path.endsWith('claude') &&
            c.args.join(' ') === 'auth status --json',
        ),
      ).toBe(true);
    });

    it('reads a signed-out answer the CLI gave with a NON-ZERO exit', async () => {
      // claude 2.1.280 exits 1 for a signed-out profile while still printing a
      // well-formed body (measured). Discarding a failed exit's stdout turned
      // every signed-out account into UNKNOWN, and the card offered no cure.
      const binDir = sandboxDir('bin');
      fakeBinary(binDir, 'claude');
      vi.stubEnv('PATH', binDir);
      stubExec((_file, args) => {
        if (args[0] !== 'auth') {
          return { stdout: '2.1.280 (Claude Code)\n' };
        }
        // A real non-zero exit carries the binary's own status as a NUMERIC
        // `code`, which is how the probe tells "it ran and answered" from a
        // spawn that never got that far (`ENOENT`, a timeout's kill).
        const failed = new Error('Command failed') as Error & {
          stdout: string;
          code: number;
        };
        failed.stdout = '{"loggedIn":false,"authMethod":"none"}';
        failed.code = 1;
        return failed;
      });

      const [claude] = await detectClis(settingsWith({}));

      expect(claude?.loggedIn).toBe(false);
    });

    it('asks each named configuration under its own CLAUDE_CONFIG_DIR', async () => {
      // What lets a configuration row offer ONE verb instead of drawing both
      // Sign in and Sign out beside each other.
      const binDir = sandboxDir('bin');
      fakeBinary(binDir, 'claude');
      vi.stubEnv('PATH', binDir);
      mocks.execFile.mockImplementation(
        (
          file: string,
          args: string[],
          opts: { env?: NodeJS.ProcessEnv } | undefined,
          cb: ExecFileCallback,
        ) => {
          mocks.calls.push({ path: file, args, options: opts });
          if (args[0] !== 'auth') {
            cb(null, { stdout: '2.1.280 (Claude Code)\n', stderr: '' });
            return;
          }
          const dir = opts?.env?.CLAUDE_CONFIG_DIR;
          cb(null, {
            stdout: JSON.stringify({ loggedIn: dir === '/p/work' }),
            stderr: '',
          });
        },
      );

      const [claude, cursor] = await detectClis({
        ...settingsWith({}),
        configProfiles: [
          {
            id: 'a',
            name: 'work',
            agent: 'claude',
            dir: '/p/work',
            color: 'blue',
          },
          {
            id: 'b',
            name: 'lab',
            agent: 'claude',
            dir: '/p/lab',
            color: 'green',
          },
        ],
      });

      expect(claude?.profileLogins).toEqual({
        '/p/work': true,
        '/p/lab': false,
      });
      expect(cursor?.profileLogins ?? {}).toEqual({});
    });

    it("reads each configuration's account from its own reply, and none for a signed-out one", async () => {
      const binDir = sandboxDir('bin');
      fakeBinary(binDir, 'claude');
      vi.stubEnv('PATH', binDir);
      const replies: Record<string, object> = {
        default: {
          loggedIn: true,
          email: 'sergey@example.com',
          orgName: "sergey@example.com's Organization",
          subscriptionType: 'max',
          planTier: 'max_5x',
        },
        '/p/work': {
          loggedIn: true,
          email: 'dev@corp.com',
          orgName: 'Corp Labs',
          subscriptionType: 'team',
        },
        '/p/lab': { loggedIn: false, email: 'stale@old.com' },
      };
      mocks.execFile.mockImplementation(
        (
          file: string,
          args: string[],
          opts: { env?: NodeJS.ProcessEnv } | undefined,
          cb: ExecFileCallback,
        ) => {
          mocks.calls.push({ path: file, args, options: opts });
          if (args[0] !== 'auth') {
            cb(null, { stdout: '2.1.280 (Claude Code)\n', stderr: '' });
            return;
          }
          const dir = opts?.env?.CLAUDE_CONFIG_DIR ?? 'default';
          cb(null, { stdout: JSON.stringify(replies[dir]), stderr: '' });
        },
      );

      const [claude] = await detectClis({
        ...settingsWith({}),
        configProfiles: [
          {
            id: 'a',
            name: 'work',
            agent: 'claude',
            dir: '/p/work',
            color: 'blue',
          },
          {
            id: 'b',
            name: 'lab',
            agent: 'claude',
            dir: '/p/lab',
            color: 'green',
          },
        ],
      });

      expect(claude?.account).toEqual({
        email: 'sergey@example.com',
        organization: null,
        plan: 'Max 5x',
      });
      expect(claude?.profileAccounts).toEqual({
        '/p/work': {
          email: 'dev@corp.com',
          organization: 'Corp Labs',
          plan: 'Team',
        },
        '/p/lab': null,
      });
      expect(JSON.stringify(claude)).not.toContain('stale@');
    });

    it('asks each CLI only about ITS OWN named configurations, each under its own variable', async () => {
      // A directory belongs to one CLI: `claude auth status` pointed at a codex
      // home would answer for nobody (and could write claude state there).
      const binDir = sandboxDir('bin');
      fakeBinary(binDir, 'claude');
      fakeBinary(binDir, 'codex');
      fakeBinary(binDir, 'cursor-agent');
      vi.stubEnv('PATH', binDir);
      mocks.execFile.mockImplementation(
        (
          file: string,
          args: string[],
          opts: { env?: NodeJS.ProcessEnv } | undefined,
          cb: ExecFileCallback,
        ) => {
          mocks.calls.push({ path: file, args, options: opts });
          if (args[0] === 'auth') {
            cb(null, {
              stdout: JSON.stringify({ loggedIn: true }),
              stderr: '',
            });
          } else if (args.join(' ') === 'login status') {
            if (opts?.env?.CODEX_HOME === '/p/codex-work') {
              cb(null, { stdout: '', stderr: 'Logged in using ChatGPT\n' });
            } else {
              cb(
                Object.assign(new Error('Command failed'), {
                  code: 1,
                  stdout: '',
                  stderr: 'Not logged in\n',
                }),
              );
            }
          } else if (args[0] === 'status') {
            const profile =
              opts?.env?.AGENT_CLI_CREDENTIAL_STORE === 'file'
                ? opts.env.HOME
                : undefined;
            cb(null, {
              stdout: JSON.stringify({
                isAuthenticated: profile === undefined,
              }),
              stderr: '',
            });
          } else {
            cb(null, { stdout: '1.0.0\n', stderr: '' });
          }
        },
      );

      const detections = await detectClis({
        ...settingsWith({}),
        configProfiles: [
          {
            id: 'a',
            name: 'claude work',
            agent: 'claude',
            dir: '/p/claude-work',
            color: 'blue',
          },
          {
            id: 'b',
            name: 'codex work',
            agent: 'codex',
            dir: '/p/codex-work',
            color: 'green',
          },
          {
            id: 'c',
            name: 'codex lab',
            agent: 'codex',
            dir: '/p/codex-lab',
            color: 'red',
          },
          {
            id: 'd',
            name: 'cursor x',
            agent: 'cursor-agent',
            dir: '/p/cursor-x',
            color: 'blue',
          },
        ],
      });
      const of = (kind: string): CliDetection | undefined =>
        detections.find((d) => d.kind === kind);

      expect(of('claude')?.profileLogins).toEqual({ '/p/claude-work': true });
      expect(of('codex')?.profileLogins).toEqual({
        '/p/codex-work': true,
        '/p/codex-lab': false,
      });
      expect(of('cursor-agent')?.loggedIn).toBe(true);
      expect(of('cursor-agent')?.profileLogins).toEqual({
        '/p/cursor-x': false,
      });
      // And no probe ever ran under another CLI's directory: the claude probe
      // sees only claude's, the codex probe only codex's, and cursor's file
      // store only cursor's.
      const seen = (
        name: 'CLAUDE_CONFIG_DIR' | 'CODEX_HOME' | 'AGENT_CLI_CREDENTIAL_STORE',
      ): { path: string; value: unknown }[] =>
        mocks.calls
          .map((call) => ({
            path: call.path,
            value: call.options?.env?.[name],
          }))
          .filter(({ value }) => value !== undefined);
      expect(
        new Set(seen('CLAUDE_CONFIG_DIR').map(({ value }) => value)),
      ).toEqual(new Set(['/p/claude-work']));
      expect(
        [...new Set(seen('CODEX_HOME').map(({ value }) => value))].sort(),
      ).toEqual(['/p/codex-lab', '/p/codex-work']);
      expect(
        seen('AGENT_CLI_CREDENTIAL_STORE').every(({ path }) =>
          path.endsWith('cursor-agent'),
        ),
      ).toBe(true);
    });
  });

  describe('sign-in status (cursor-agent)', () => {
    it("reads the CLI's structured answer, not its prose", async () => {
      const binDir = sandboxDir('bin');
      fakeBinary(binDir, 'cursor-agent');
      vi.stubEnv('PATH', binDir);
      stubExec((_file, args) =>
        args[0] === 'status'
          ? {
              stdout: JSON.stringify({
                status: 'authenticated',
                isAuthenticated: true,
                hasAccessToken: true,
              }),
            }
          : { stdout: '2026.08.11-e8db854\n' },
      );

      const [, cursor] = await detectClis(settingsWith({}));

      expect(cursor?.loggedIn).toBe(true);
      // `--format json` is the whole point: drop it and the probe is back to
      // matching human wording, which has a third state it cannot express.
      expect(
        mocks.calls.some(
          (c) =>
            c.path.endsWith('cursor-agent') &&
            c.args.join(' ') === 'status --format json',
        ),
      ).toBe(true);
    });

    it('reports false when the CLI says isAuthenticated: false', async () => {
      const binDir = sandboxDir('bin');
      fakeBinary(binDir, 'cursor-agent');
      vi.stubEnv('PATH', binDir);
      stubExec((_file, args) =>
        args[0] === 'status'
          ? {
              stdout: JSON.stringify({
                status: 'unauthenticated',
                isAuthenticated: false,
              }),
            }
          : { stdout: '2026.08.11-e8db854\n' },
      );

      const [, cursor] = await detectClis(settingsWith({}));

      expect(cursor?.loggedIn).toBe(false);
    });

    it('reports false for a PARTIALLY authenticated session', async () => {
      // The state that broke the prose matcher, and the reason this probe reads
      // a boolean. `cursor-agent` has a third status — `partially-authenticated`
      // (access token, no refresh token) — whose message is "Partially
      // authenticated (missing refresh token)". That matched neither wording, so
      // the chip rendered READY for an account whose own answer was
      // isAuthenticated:false, and turns then failed on Authentication required.
      const binDir = sandboxDir('bin');
      fakeBinary(binDir, 'cursor-agent');
      vi.stubEnv('PATH', binDir);
      stubExec((_file, args) =>
        args[0] === 'status'
          ? {
              stdout: JSON.stringify({
                status: 'partially-authenticated',
                isAuthenticated: false,
                hasAccessToken: true,
                hasRefreshToken: false,
                message: 'Partially authenticated (missing refresh token)',
              }),
            }
          : { stdout: '2026.08.11-e8db854\n' },
      );

      const [, cursor] = await detectClis(settingsWith({}));

      expect(cursor?.loggedIn).toBe(false);
    });

    // Never a guessed false: an answer this probe cannot read must not tell a
    // signed-in user to sign in. Each row enters a DIFFERENT guard — the throw,
    // the non-object check, and the missing-boolean check. Without the last two,
    // rewriting the return as `Boolean(value)` (the exact mistake the doc block
    // warns about) keeps every other sign-in test green.
    it.each([
      ['output that is not JSON at all', 'Status check error: unreachable\n'],
      ['a JSON reply that is not an object', 'null'],
      ['a JSON object with no such boolean', '{"status":"unauthenticated"}'],
      ['a boolean field of the wrong type', '{"isAuthenticated":"yes"}'],
    ])('reports null for %s', async (_label, statusStdout) => {
      const binDir = sandboxDir('bin');
      fakeBinary(binDir, 'cursor-agent');
      vi.stubEnv('PATH', binDir);
      stubExec((_file, args) =>
        args[0] === 'status'
          ? { stdout: statusStdout }
          : { stdout: '2026.08.11-e8db854\n' },
      );

      const [, cursor] = await detectClis(settingsWith({}));

      expect(cursor?.loggedIn).toBeNull();
    });

    it("withholds every other agent's credentials from each probe child", async () => {
      // The daemon strips these from every child it spawns; this process had no
      // such gate, so a login probe — an authenticated call that talks to the
      // vendor — ran holding the rival agent's token. Twin of child-env.ts.
      const binDir = sandboxDir('bin');
      for (const kind of CLI_KINDS) {
        fakeBinary(binDir, kind);
      }
      vi.stubEnv('PATH', binDir);
      // Stub EVERY member of every list, so a name added to any descriptor is
      // covered by construction. Naming a chosen pair here would leave the rest
      // deletable with nothing going red — and `child-env.ts` records that two
      // of the Anthropic names were once omitted on the daemon side exactly
      // that way.
      for (const key of ALL_AGENT_ENV_KEYS) {
        vi.stubEnv(key, `value-of-${key}`);
      }
      stubExec((_file, args) =>
        args[0] === 'status'
          ? { stdout: JSON.stringify({ isAuthenticated: true }) }
          : { stdout: 'some-version\n' },
      );

      await detectClis(settingsWith({}));

      // Each keeps its OWN credentials and is denied every other's. Both
      // directions, because the point is not stripping every secret — it is
      // that no agent's binary sees another's.
      for (const kind of CLI_KINDS) {
        const own = AGENT_DESCRIPTORS[kind].ownEnvKeys;
        const calls = mocks.calls.filter((c) =>
          c.path.endsWith(`${sep}${kind}`),
        );
        expect(calls.length).toBeGreaterThan(0);
        for (const call of calls) {
          for (const key of ALL_AGENT_ENV_KEYS) {
            expect(call.options?.env?.[key]).toBe(
              own.includes(key) ? `value-of-${key}` : undefined,
            );
          }
        }
      }
    });

    it('reports null — never a guessed false — when the status probe itself fails', async () => {
      const binDir = sandboxDir('bin');
      fakeBinary(binDir, 'cursor-agent');
      vi.stubEnv('PATH', binDir);
      stubExec((_file, args) =>
        args[0] === 'status'
          ? Object.assign(new Error('spawn ETIMEDOUT'), { code: 'ETIMEDOUT' })
          : { stdout: '2026.08.04-aaa8809\n' },
      );

      const [, cursor] = await detectClis(settingsWith({}));

      // A failed probe must not read as signed-out: that would tell an
      // already signed-in user to sign in, over a control that fixes nothing.
      expect(cursor?.loggedIn).toBeNull();
      // The version probe still succeeded independently of the login one.
      expect(cursor?.found).toBe(true);
    });
  });

  describe('sign-in status (grok)', () => {
    const GROK_VERSION = 'grok 2.0.9 (a43f92cc35ed, public 1.0.100) [unified]';

    function grokDetection(
      loginStdout: () => { stdout: string } | Error,
    ): Promise<CliDetection | undefined> {
      const binDir = sandboxDir('bin');
      fakeBinary(binDir, 'grok');
      vi.stubEnv('PATH', binDir);
      stubExec((_file, args) =>
        args[0] === 'whoami' ? loginStdout() : { stdout: `${GROK_VERSION}\n` },
      );
      return detectClis(settingsWith({})).then((detections) =>
        detections.find((d) => d.kind === 'grok'),
      );
    }

    it("reads the CLI's structured answer, not its prose", async () => {
      const grok = await grokDetection(() => ({
        stdout: JSON.stringify({
          status: 'authenticated',
          isAuthenticated: true,
        }),
      }));

      expect(grok).toMatchObject({
        found: true,
        version: GROK_VERSION,
        loggedIn: true,
      });
      expect(
        mocks.calls.some(
          (c) =>
            c.path.endsWith('grok') &&
            c.args.join(' ') === 'whoami --format json',
        ),
      ).toBe(true);
    });

    it('reads a signed-out answer from its plain wording and failing exit', async () => {
      const grok = await grokDetection(() =>
        Object.assign(new Error('Command failed'), {
          code: 1,
          stdout: 'Not logged in\n',
          stderr: '',
        }),
      );

      expect(grok?.loggedIn).toBe(false);
    });

    it('reports null — never a guessed false — when the sign-in probe itself fails', async () => {
      const grok = await grokDetection(() =>
        Object.assign(new Error('spawn ETIMEDOUT'), { code: 'ETIMEDOUT' }),
      );

      expect(grok?.loggedIn).toBeNull();
      expect(grok?.found).toBe(true);
    });

    it('asks each named grok configuration under its own GROK_HOME', async () => {
      const binDir = sandboxDir('bin');
      fakeBinary(binDir, 'grok');
      vi.stubEnv('PATH', binDir);
      mocks.execFile.mockImplementation(
        (
          file: string,
          args: string[],
          opts: { env?: NodeJS.ProcessEnv } | undefined,
          cb: ExecFileCallback,
        ) => {
          mocks.calls.push({ path: file, args, options: opts });
          if (args[0] !== 'whoami') {
            cb(null, { stdout: `${GROK_VERSION}\n`, stderr: '' });
            return;
          }
          cb(null, {
            stdout: JSON.stringify({
              isAuthenticated: opts?.env?.GROK_HOME === '/p/grok-work',
            }),
            stderr: '',
          });
        },
      );

      const detections = await detectClis({
        ...settingsWith({}),
        configProfiles: [
          {
            id: 'a',
            name: 'grok work',
            agent: 'grok',
            dir: '/p/grok-work',
            color: 'blue',
          },
          {
            id: 'b',
            name: 'grok lab',
            agent: 'grok',
            dir: '/p/grok-lab',
            color: 'red',
          },
        ],
      });

      expect(detections.find((d) => d.kind === 'grok')?.profileLogins).toEqual({
        '/p/grok-work': true,
        '/p/grok-lab': false,
      });
    });
  });

  describe('sign-in status (codex)', () => {
    /** A codex binary whose `login status` answers `reply`, as 0.157.1 does. */
    function stubCodexStatus(reply: {
      stderr: string;
      exitCode: number;
    }): void {
      const binDir = sandboxDir('bin');
      fakeBinary(binDir, 'codex');
      vi.stubEnv('PATH', binDir);
      stubExec((_file, args) => {
        if (args.join(' ') !== 'login status') {
          return { stdout: 'codex-cli 0.157.1\n' };
        }
        // Measured: both answers go to STDERR with stdout empty, and the
        // signed-out one exits 1 — which `execFile` delivers as a rejection.
        return reply.exitCode === 0
          ? { stdout: '', stderr: reply.stderr }
          : Object.assign(new Error('Command failed: codex login status'), {
              code: reply.exitCode,
              stdout: '',
              stderr: reply.stderr,
            });
      });
    }

    async function detectCodex(): Promise<CliDetection | undefined> {
      const detections = await detectClis(settingsWith({}));
      return detections.find((d) => d.kind === 'codex');
    }

    it('reads a signed-in answer off stderr', async () => {
      stubCodexStatus({ stderr: 'Logged in using ChatGPT\n', exitCode: 0 });

      expect((await detectCodex())?.loggedIn).toBe(true);
    });

    it('reads a signed-out answer from its non-zero exit and wording together', async () => {
      stubCodexStatus({ stderr: 'Not logged in\n', exitCode: 1 });

      expect((await detectCodex())?.loggedIn).toBe(false);
    });

    it.each([
      ['a signed-in wording on a failing exit', 'Logged in using ChatGPT', 1],
      ['a signed-out wording on a clean exit', 'Not logged in', 0],
      ['wording it has never been seen to print', 'Error: config.toml', 1],
    ])('reports null for %s', async (_label, stderr, exitCode) => {
      stubCodexStatus({ stderr, exitCode });

      expect((await detectCodex())?.loggedIn).toBeNull();
    });
  });
});

/** What the fake codex answers `account/read` with. */
type RpcScript =
  { result: unknown } | { error: unknown } | { raw: string } | 'silent';

interface FakeChild extends EventEmitter {
  stdin: Writable;
  stdout: PassThrough;
  kill: ReturnType<typeof vi.fn>;
}

/** A codex child on pipes: `initialize` is answered, `account/read` as scripted. */
function fakeCodexChild(accountRead: RpcScript): FakeChild {
  const child = new EventEmitter() as FakeChild;
  child.stdout = new PassThrough();
  child.kill = vi.fn(() => true);
  child.stdin = new Writable({
    write(chunk: Buffer, _encoding, done) {
      const request = JSON.parse(chunk.toString()) as {
        id?: number;
        method: string;
      };
      if (request.id === undefined) {
        done();
        return;
      }
      const script: RpcScript =
        request.method === 'account/read' ? accountRead : { result: {} };
      if (script === 'silent') {
        done();
        return;
      }
      if ('raw' in script) {
        child.stdout.write(script.raw + '\n');
        setImmediate(() => child.emit('close', 0, null));
      } else {
        child.stdout.write(
          JSON.stringify({ id: request.id, ...script }) + '\n',
        );
      }
      done();
    },
  });
  return child;
}

/** A child that ends at once, as a CLI does when it cannot be asked. */
function exitingChild(code: number | null = 1): FakeChild {
  const child = new EventEmitter() as FakeChild;
  child.stdout = new PassThrough();
  child.stdin = new Writable({
    write(_chunk, _encoding, done) {
      done();
    },
  });
  child.kill = vi.fn(() => true);
  process.nextTick(() => child.emit('close', code, null));
  return child;
}

describe('account over JSON-RPC (codex)', () => {
  const SIGNED_IN = { stderr: 'Logged in using ChatGPT\n', exitCode: 0 };
  const PLUS = {
    account: {
      type: 'chatgpt',
      email: 'dev@example.com',
      planType: 'plus',
      workspaceName: null,
    },
  };
  const SIGN_IN_READING = { email: null, organization: null, plan: 'ChatGPT' };
  const children: FakeChild[] = [];

  function stubCodex(
    login: { stderr: string; exitCode: number },
    accountRead: RpcScript,
  ): void {
    const binDir = sandboxDir('bin');
    fakeBinary(binDir, 'codex');
    vi.stubEnv('PATH', binDir);
    stubExec((_file, args) => {
      if (args.join(' ') !== 'login status') {
        return { stdout: 'codex-cli 0.157.1\n' };
      }
      return login.exitCode === 0
        ? { stdout: '', stderr: login.stderr }
        : Object.assign(new Error('Command failed: codex login status'), {
            code: login.exitCode,
            stdout: '',
            stderr: login.stderr,
          });
    });
    mocks.spawn.mockImplementation(() => {
      const child = fakeCodexChild(accountRead);
      children.push(child);
      return child;
    });
  }

  function withProfile(dir: string): Settings {
    return {
      ...settingsWith({}),
      configProfiles: [
        {
          id: 'codex-work',
          name: 'codex work',
          agent: 'codex',
          dir,
          color: 'green',
        },
      ],
    };
  }

  async function detectCodex(
    settings: Settings,
  ): Promise<CliDetection | undefined> {
    return (await detectClis(settings)).find((d) => d.kind === 'codex');
  }

  beforeEach(() => {
    children.length = 0;
  });

  it("names the account codex reports, asked under the profile's own CODEX_HOME", async () => {
    stubCodex(SIGNED_IN, { result: PLUS });

    const codex = await detectCodex(withProfile('/p/codex-work'));

    const plus = {
      email: 'dev@example.com',
      organization: null,
      plan: 'ChatGPT Plus',
    };
    expect(codex?.account).toEqual(plus);
    expect(codex?.profileAccounts).toEqual({ '/p/codex-work': plus });
    expect(mocks.spawn).toHaveBeenCalledWith(
      expect.stringMatching(/codex$/),
      ['app-server'],
      expect.objectContaining({
        env: expect.objectContaining({ CODEX_HOME: '/p/codex-work' }),
      }),
    );
    expect(children.length).toBeGreaterThan(0);
    for (const child of children) {
      expect(child.kill).toHaveBeenCalledWith('SIGKILL');
    }
  });

  it('keeps the sign-in reading when the reply names no address', async () => {
    stubCodex(SIGNED_IN, { result: { account: { type: 'apiKey' } } });

    const codex = await detectCodex(settingsWith({}));

    expect(codex?.account).toEqual(SIGN_IN_READING);
  });

  it('keeps the sign-in reading when codex answers account/read with an error', async () => {
    stubCodex(SIGNED_IN, {
      error: { code: -32601, message: 'method not found' },
    });

    const codex = await detectCodex(settingsWith({}));

    expect(codex?.account).toEqual(SIGN_IN_READING);
  });

  it('keeps the sign-in reading when the reply is not JSON and the CLI exits', async () => {
    stubCodex(SIGNED_IN, { raw: 'codex: unexpected output' });

    const codex = await detectCodex(settingsWith({}));

    expect(codex?.account).toEqual(SIGN_IN_READING);
  });

  it('kills a CLI that never answers at its deadline and keeps the sign-in reading', async () => {
    stubCodex(SIGNED_IN, 'silent');
    vi.useFakeTimers();
    try {
      const pending = detectCodex(settingsWith({}));
      let finished = false;
      void pending.finally(() => {
        finished = true;
      });
      for (let tick = 0; tick < 20 && !finished; tick++) {
        await vi.advanceTimersByTimeAsync(1000);
      }
      expect((await pending)?.account).toEqual(SIGN_IN_READING);
    } finally {
      vi.useRealTimers();
    }
    expect(children[0]?.kill).toHaveBeenCalledWith('SIGKILL');
  });

  it('keeps the sign-in reading when the CLI cannot be started', async () => {
    stubCodex(SIGNED_IN, 'silent');
    mocks.spawn.mockImplementation(() => {
      const child = fakeCodexChild('silent');
      process.nextTick(() =>
        child.emit(
          'error',
          Object.assign(new Error('spawn codex ENOENT'), { code: 'ENOENT' }),
        ),
      );
      return child;
    });

    const codex = await detectCodex(settingsWith({}));

    expect(codex?.account).toEqual(SIGN_IN_READING);
  });

  it('asks for no account of a CLI that says it is signed out', async () => {
    stubCodex({ stderr: 'Not logged in\n', exitCode: 1 }, { result: PLUS });

    const codex = await detectCodex(settingsWith({}));

    expect(codex?.loggedIn).toBe(false);
    expect(children).toHaveLength(0);
  });
});

describe('probe children at once', () => {
  it('keeps a whole detection to a pair of children, whatever the CLIs and profiles ask, and answers as before', async () => {
    const dir = sandboxDir('bins');
    const cliPaths = Object.fromEntries(
      CLI_KINDS.map((kind) => [kind, fakeBinary(dir, kind)]),
    ) as Settings['cliPaths'];
    const settings: Settings = {
      ...settingsWith(cliPaths),
      configProfiles: CLI_KINDS.map((agent, at) => ({
        id: `p${at}`,
        name: `profile ${at}`,
        agent,
        dir: join(root, `profile-${at}`),
        color: 'blue',
      })),
    };
    let live = 0;
    let peak = 0;
    let started = 0;
    const probeOptions: { timeout?: number; killSignal?: string }[] = [];
    mocks.execFile.mockImplementation(
      (
        _file: string,
        _args: string[],
        opts: { timeout?: number; killSignal?: string },
        cb: ExecFileCallback,
      ) => {
        probeOptions.push(opts);
        started += 1;
        live += 1;
        peak = Math.max(peak, live);
        setImmediate(() => {
          live -= 1;
          cb(null, { stdout: '2.0.0 (stub)\n', stderr: '' });
        });
      },
    );
    mocks.spawn.mockImplementation(() => {
      started += 1;
      live += 1;
      peak = Math.max(peak, live);
      const child = exitingChild(44);
      child.once('close', () => {
        live -= 1;
      });
      return child;
    });

    const detections = await detectClis(settings);

    expect(started).toBeGreaterThan(CLI_PROBE_CONCURRENCY * 4);
    expect(peak).toBe(CLI_PROBE_CONCURRENCY);
    expect(probeOptions.length).toBeGreaterThan(CLI_KINDS.length * 2);
    expect(
      probeOptions.every(
        (opts) => opts.killSignal === 'SIGKILL' && opts.timeout === 5000,
      ),
    ).toBe(true);
    expect(detections.map((one) => [one.kind, one.found, one.version])).toEqual(
      CLI_KINDS.map((kind) => [kind, true, '2.0.0 (stub)']),
    );
  });

  it('serves two overlapping detections in the order they asked, the older one first', async () => {
    const pathsIn = (dir: string): Settings['cliPaths'] =>
      Object.fromEntries(
        CLI_KINDS.map((kind) => [kind, fakeBinary(dir, kind)]),
      );
    const older = sandboxDir('older');
    const newer = sandboxDir('newer');
    const immediate = (): Promise<void> =>
      new Promise((resolve) => {
        setImmediate(resolve);
      });
    const started: string[] = [];
    const releases: (() => void)[] = [];
    mocks.execFile.mockImplementation(
      (file: string, _args: string[], _opts: unknown, cb: ExecFileCallback) => {
        started.push(file.startsWith(older) ? 'older' : 'newer');
        releases.push(() => {
          cb(null, { stdout: '2.0.0 (stub)\n', stderr: '' });
        });
      },
    );
    const first = detectClis(settingsWith(pathsIn(older)), null);
    await immediate();
    const second = detectClis(settingsWith(pathsIn(newer)), null);
    await immediate();
    let finished = false;
    const both = Promise.all([first, second]).then(() => {
      finished = true;
    });

    while (!finished) {
      releases.shift()?.();
      await immediate();
    }
    await both;

    expect(started.filter((who) => who === 'older').length).toBeGreaterThan(
      CLI_PROBE_CONCURRENCY,
    );
    expect(started.lastIndexOf('older')).toBeLessThan(started.indexOf('newer'));
  });

  it('frees the slot of a probe that fails, so the rest still run', async () => {
    const dir = sandboxDir('bins');
    const cliPaths = Object.fromEntries(
      CLI_KINDS.map((kind) => [kind, fakeBinary(dir, kind)]),
    ) as Settings['cliPaths'];
    stubExec((file, args) =>
      file.endsWith('claude') && args[0] === '--version'
        ? new Error('boom')
        : { stdout: '2.0.0 (stub)\n' },
    );

    const detections = await detectClis(settingsWith(cliPaths));

    expect(detections.map((one) => [one.kind, one.version])).toEqual(
      CLI_KINDS.map((kind) => [
        kind,
        kind === 'claude' ? null : '2.0.0 (stub)',
      ]),
    );
  });
});

describe('readClis', () => {
  const detected = async (
    ...asked: Parameters<typeof readClis>
  ): Promise<CliDetection[]> => (await readClis(...asked)).detections;

  const versionProbes = (): number =>
    mocks.calls.filter((call) => call.args.includes('--version')).length;

  it('answers a page asking within maxAgeMs from the last detection, spawning no probe', async () => {
    vi.stubEnv('PATH', sandboxDir('bin'));
    fakeBinary(join(root, 'bin'), 'claude');
    stubExec(() => ({ stdout: '1.0.0\n' }));
    const settings = settingsWith({});
    let now = 1_000;
    const clock = (): number => now;

    const first = await detected(settings, undefined, clock);
    const probesAfterFirst = versionProbes();
    expect(probesAfterFirst).toBeGreaterThan(0);

    now += 30_000;
    expect(await detected(settings, 60_000, clock)).toBe(first);
    expect(versionProbes()).toBe(probesAfterFirst);

    now += 40_000;
    await detected(settings, 60_000, clock);
    expect(versionProbes()).toBe(probesAfterFirst * 2);
  });

  it('asks afresh without maxAgeMs and when the paths or profiles changed', async () => {
    vi.stubEnv('PATH', sandboxDir('bin'));
    fakeBinary(join(root, 'bin'), 'claude');
    stubExec(() => ({ stdout: '1.0.0\n' }));
    const settings = settingsWith({});
    const clock = (): number => 5_000;

    await detected(settings, undefined, clock);
    const once = versionProbes();
    await detected(settings, undefined, clock);
    expect(versionProbes()).toBe(once * 2);

    await detected(
      {
        ...settings,
        configProfiles: [],
        cliPaths: { claude: '/nowhere/claude' },
      },
      60_000,
      clock,
    );
    expect(versionProbes()).toBeGreaterThan(once * 2);
  });

  it('drops a detection that failed, so the next read within maxAgeMs asks again', async () => {
    const settings = settingsWith({});
    const clock = (): number => 9_000;
    const detect = vi
      .fn<(settings: Settings) => Promise<CliDetection[]>>()
      .mockRejectedValueOnce(new Error('probe failed'))
      .mockResolvedValueOnce([]);

    await expect(detected(settings, undefined, clock, detect)).rejects.toThrow(
      'probe failed',
    );
    await expect(detected(settings, 60_000, clock, detect)).resolves.toEqual(
      [],
    );

    expect(detect).toHaveBeenCalledTimes(2);
  });
});

describe('a saved login the Keychain did not give', () => {
  const SIGNED_OUT = '{"loggedIn":false,"authMethod":"none"}';
  const user = userInfo().username;

  function claudeOnPath(reply: string | Error): void {
    const binDir = sandboxDir('bin');
    fakeBinary(binDir, 'claude');
    vi.stubEnv('PATH', binDir);
    stubExec((_file, args) => {
      if (args[0] !== 'auth') {
        return { stdout: '2.1.346 (Claude Code)\n' };
      }
      return typeof reply === 'string' ? { stdout: reply } : reply;
    });
  }

  function keychain(status: (service: string) => number | 'no-answer' | null) {
    return vi.fn<SecurityRunner>(async (args) => status(args[5]!));
  }

  async function claudeWith(
    security: SecurityRunner,
    profiles: Settings['configProfiles'] = [],
  ): Promise<CliDetection> {
    const [claude] = await detectClis(
      { ...settingsWith({}), configProfiles: profiles },
      security,
    );
    return claude!;
  }

  it('reads the item claude reads, asking for its status alone', async () => {
    claudeOnPath(SIGNED_OUT);
    const security = keychain(() => 0);

    await claudeWith(security);

    expect(security.mock.calls).toEqual([
      [
        [
          'find-generic-password',
          '-a',
          user,
          '-w',
          '-s',
          'Claude Code-credentials',
        ],
      ],
    ]);
  });

  it.each([
    { exit: 0, what: 'a readable item' },
    { exit: 44, what: 'no such item' },
  ])('leaves "signed out" standing for $what', async ({ exit }) => {
    claudeOnPath(SIGNED_OUT);

    const claude = await claudeWith(keychain(() => exit));

    expect(claude.loggedIn).toBe(false);
    expect(claude).not.toHaveProperty('loginUnreadable');
  });

  it.each([
    { exit: 36, what: 'interaction is not allowed' },
    { exit: 51, what: 'the item refused it' },
    { exit: 'no-answer' as const, what: 'it never answered' },
  ])('reads loggedIn null, not signed out, when $what', async ({ exit }) => {
    claudeOnPath(SIGNED_OUT);

    const claude = await claudeWith(keychain(() => exit));

    expect(claude.loggedIn).toBeNull();
    expect(claude.loginUnreadable).toBe(true);
  });

  it('names it too when the probe itself was killed for hanging', async () => {
    claudeOnPath(
      Object.assign(new Error('spawn ETIMEDOUT'), { code: 'ETIMEDOUT' }),
    );

    const claude = await claudeWith(keychain(() => 'no-answer'));

    expect(claude.loggedIn).toBeNull();
    expect(claude.loginUnreadable).toBe(true);
  });

  it('leaves the CLI’s answer standing when security never ran', async () => {
    claudeOnPath(SIGNED_OUT);

    const claude = await claudeWith(keychain(() => null));

    expect(claude.loggedIn).toBe(false);
    expect(claude).not.toHaveProperty('loginUnreadable');
  });

  it('never touches the Keychain for an account that is signed in', async () => {
    claudeOnPath('{"loggedIn":true}');
    const security = keychain(() => 36);

    const claude = await claudeWith(security);

    expect(security).not.toHaveBeenCalled();
    expect(claude).not.toHaveProperty('loginUnreadable');
  });

  it('reads each configuration under its own item and names only the refused ones', async () => {
    claudeOnPath(SIGNED_OUT);
    const suffixOf = (dir: string): string =>
      createHash('sha256').update(dir).digest('hex').slice(0, 8);
    const work = `Claude Code-credentials-${suffixOf('/p/work')}`;
    const security = keychain((service) => (service === work ? 36 : 44));

    const claude = await claudeWith(security, [
      {
        id: 'a',
        name: 'work',
        agent: 'claude',
        dir: '/p/work',
        color: 'blue',
      },
      {
        id: 'b',
        name: 'lab',
        agent: 'claude',
        dir: '/p/lab',
        color: 'green',
      },
    ]);

    expect(claude.unreadableProfiles).toEqual(['/p/work']);
    expect(claude.profileLogins).toEqual({ '/p/work': null, '/p/lab': false });
    expect(claude.loggedIn).toBe(false);
    expect(claude).not.toHaveProperty('loginUnreadable');
    expect(security.mock.calls.map(([args]) => args[5]).sort()).toEqual(
      [
        'Claude Code-credentials',
        work,
        `Claude Code-credentials-${suffixOf('/p/lab')}`,
      ].sort(),
    );
  });

  it('suffixes the default item too when the shell names a config directory', async () => {
    vi.stubEnv('CLAUDE_CONFIG_DIR', '/p/mine');
    claudeOnPath(SIGNED_OUT);
    const security = keychain(() => 44);

    await claudeWith(security);

    const suffix = createHash('sha256')
      .update('/p/mine')
      .digest('hex')
      .slice(0, 8);
    expect(security.mock.calls[0]![0][5]).toBe(
      `Claude Code-credentials-${suffix}`,
    );
  });

  it('reads cursor’s default item only; a named configuration keeps a file', async () => {
    const binDir = sandboxDir('bin');
    fakeBinary(binDir, 'cursor-agent');
    vi.stubEnv('PATH', binDir);
    stubExec((_file, args) =>
      args[0] === 'status'
        ? { stdout: '{"isAuthenticated":false}' }
        : { stdout: '2026.12.04\n' },
    );
    const security = keychain(() => 36);

    const [, cursor] = await detectClis(
      {
        ...settingsWith({}),
        configProfiles: [
          {
            id: 'c',
            name: 'work',
            agent: 'cursor-agent',
            dir: '/p/cursor',
            color: 'blue',
          },
        ],
      },
      security,
    );

    expect(security.mock.calls.map(([args]) => [args[2], args[5]])).toEqual([
      ['cursor-user', 'cursor-access-token'],
    ]);
    expect(cursor?.loginUnreadable).toBe(true);
    expect(cursor?.profileLogins).toEqual({ '/p/cursor': false });
    expect(cursor).not.toHaveProperty('unreadableProfiles');
  });

  it('is skipped off macOS', async () => {
    const platform = Object.getOwnPropertyDescriptor(process, 'platform')!;
    Object.defineProperty(process, 'platform', { value: 'linux' });
    try {
      claudeOnPath(SIGNED_OUT);

      const [claude] = await detectClis(settingsWith({}));

      expect(claude?.loggedIn).toBe(false);
      expect(mocks.spawn).not.toHaveBeenCalledWith(
        'security',
        expect.anything(),
        expect.anything(),
      );
    } finally {
      Object.defineProperty(process, 'platform', platform);
    }
  });

  it('runs security from PATH with every stream discarded and a killing deadline', async () => {
    mocks.spawn.mockImplementation(() => exitingChild(36));

    await expect(runSecurity(['find-generic-password'])).resolves.toBe(36);

    expect(mocks.spawn).toHaveBeenCalledWith(
      'security',
      ['find-generic-password'],
      expect.objectContaining({
        stdio: 'ignore',
        timeout: 5000,
        killSignal: 'SIGKILL',
      }),
    );
  });

  it('tells a child killed at the deadline from one that never started', async () => {
    mocks.spawn.mockImplementation(() => exitingChild(null));
    await expect(runSecurity([])).resolves.toBe('no-answer');

    mocks.spawn.mockImplementation(() => {
      const child = new EventEmitter() as FakeChild;
      process.nextTick(() => {
        child.emit('error', Object.assign(new Error(), { code: 'ENOENT' }));
        child.emit('close', -2, null);
      });
      return child;
    });
    await expect(runSecurity([])).resolves.toBeNull();
  });
});
