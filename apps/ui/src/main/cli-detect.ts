import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';

import {
  CLI_KINDS,
  type CliAccount,
  type CliDetection,
  type CliKind,
  type Settings,
} from '../shared/contracts';
import {
  type AccountProbe,
  type LoginProbe,
  type LoginReply,
  parseJsonObject,
  type StdioRpc,
} from './agents/agent-descriptor';
import { descriptorFor } from './agents/agent-descriptors';
import { probeUpdate, UNKNOWN_CLI_UPDATE } from './cli-update';
import { probeVersion } from './cli-version';
import { neutralEnv, probeEnv } from './probe-env';
import { loginShellPathSettled } from './process-path';
import { resolveBinary } from './resolve-binary';

const execFileAsync = promisify(execFile);

const KEYCHAIN_READ_TIMEOUT_MS = 5000;
const KEYCHAIN_ITEM_NOT_FOUND_EXIT = 44;

/** Exit status; `no-answer` is a call killed at the deadline, null one that never ran. */
export type SecurityRunner = (
  args: readonly string[],
) => Promise<number | 'no-answer' | null>;

export const runSecurity: SecurityRunner = (args) =>
  new Promise((resolve) => {
    // `-w` prints the secret, so no stream is kept; found on PATH, so a stand's stub answers.
    const child = spawn('security', [...args], {
      env: neutralEnv(),
      stdio: 'ignore',
      timeout: KEYCHAIN_READ_TIMEOUT_MS,
      killSignal: 'SIGKILL',
    });
    child.on('error', () => resolve(null));
    child.on('close', (code) => resolve(code ?? 'no-answer'));
  });

/** A refused or unanswered read, never a missing item: claude answers signed out for both. */
async function savedLoginUnreadable(
  probe: LoginProbe,
  configDir: string | null,
  env: NodeJS.ProcessEnv,
  security: SecurityRunner | null,
): Promise<boolean> {
  const item = probe.savedLogin?.(configDir, env);
  if (!security || !item) {
    return false;
  }
  const status = await security([
    'find-generic-password',
    '-a',
    item.account,
    '-w',
    '-s',
    item.service,
  ]).catch(() => null);
  return (
    status !== null && status !== 0 && status !== KEYCHAIN_ITEM_NOT_FOUND_EXIT
  );
}

/**
 * Ask one CLI whether it is signed in, through its own descriptor's probe
 * (`agents/`). `null` on anything that is not a clear answer — no probe for
 * this kind, a command that could not run, unparseable output. Never guess
 * `false`: the readiness chip would tell a signed-in user to sign in.
 *
 * A non-zero exit is handed to the reader rather than read as signed-out here:
 * whether a CLI's non-zero exit is an ANSWER is a fact about that CLI. codex
 * answers "signed out" by exiting 1, and claude 2.1.280 exits 1 for a
 * signed-out profile with the same well-formed `{"loggedIn": false, …}` body it
 * exits 0 with when signed in (2.1.227 exited 0 for both) — so discarding the
 * output of a failed exit would turn every signed-out account into UNKNOWN, and
 * the card would offer nothing to fix it. A throw that carries no readable body
 * (a timeout, a missing binary) is still `null`.
 *
 * THE DAEMON HAS ITS OWN HOME for this CLI's auth facts — `AdapterConfig.auth`
 * in its adapter. This side exists because `detectClis` runs over IPC during
 * onboarding, before any daemon.
 *
 * `configDir` points the probe at one named configuration; omitted, the CLI
 * answers for its own default profile. The account comes from the same reply,
 * and only from one that said signed in.
 */
async function probeLogin(
  kind: CliKind,
  path: string,
  security: SecurityRunner | null,
  configDir?: string,
): Promise<LoginAnswer> {
  const probe = descriptorFor(kind).loginProbe;
  if (!probe) {
    return UNKNOWN_LOGIN;
  }
  const env = {
    ...probeEnv(kind),
    ...(configDir !== undefined && probe.profileEnv !== undefined
      ? probe.profileEnv(configDir)
      : {}),
  };
  const answer = await askLogin(path, env, probe);
  if (
    answer.loggedIn !== true &&
    (await savedLoginUnreadable(probe, configDir ?? null, env, security))
  ) {
    return { ...UNKNOWN_LOGIN, unreadable: true };
  }
  if (answer.loggedIn !== true || probe.accountProbe === undefined) {
    return answer;
  }
  const rpcAccount = await readAccountOverRpc(path, env, probe.accountProbe);
  return rpcAccount?.email ? { loggedIn: true, account: rpcAccount } : answer;
}

async function askLogin(
  path: string,
  env: NodeJS.ProcessEnv,
  probe: LoginProbe,
): Promise<LoginAnswer> {
  try {
    const { stdout, stderr } = await execFileAsync(path, [...probe.args], {
      timeout: 5000,
      env,
    });
    return answerOf(probe, { stdout, stderr, exitCode: 0 });
  } catch (error) {
    const failure = error as {
      code?: unknown;
      stdout?: unknown;
      stderr?: unknown;
    };
    // A numeric `code` is the binary's own exit status — it ran and answered.
    // Anything else (ENOENT, a timeout's kill) is a question that failed.
    return typeof failure.code === 'number'
      ? answerOf(probe, {
          stdout: typeof failure.stdout === 'string' ? failure.stdout : '',
          stderr: typeof failure.stderr === 'string' ? failure.stderr : '',
          exitCode: failure.code,
        })
      : UNKNOWN_LOGIN;
  }
}

const ACCOUNT_EXCHANGE_TIMEOUT_MS = 5000;

interface PendingReply {
  resolve: (result: unknown) => void;
  reject: (error: Error) => void;
}

/**
 * The account a CLI names through its own JSON-RPC API, asked over the child's
 * stdio with the login probe's env. The child is killed once the exchange
 * settles, at its deadline, or as soon as it ends; a failed or silent exchange
 * reads as null.
 */
function readAccountOverRpc(
  path: string,
  env: NodeJS.ProcessEnv,
  probe: AccountProbe,
): Promise<CliAccount | null> {
  return new Promise((resolve) => {
    const child = (() => {
      try {
        return spawn(path, [...probe.args], {
          env,
          stdio: ['pipe', 'pipe', 'ignore'],
        });
      } catch {
        return null;
      }
    })();
    if (child === null) {
      resolve(null);
      return;
    }
    const waiting = new Map<number, PendingReply>();
    let nextId = 1;
    let unread = '';
    let settled = false;

    const finish = (account: CliAccount | null): void => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(deadline);
      for (const pending of waiting.values()) {
        pending.reject(new Error('the CLI ended the exchange'));
      }
      waiting.clear();
      child.kill('SIGKILL');
      resolve(account);
    };
    const deadline = setTimeout(
      () => finish(null),
      ACCOUNT_EXCHANGE_TIMEOUT_MS,
    );

    const receive = (line: string): void => {
      const message = parseJsonObject(line);
      if (message === null || 'method' in message) {
        return;
      }
      const id = message['id'];
      if (typeof id !== 'number') {
        return;
      }
      const pending = waiting.get(id);
      if (pending === undefined) {
        return;
      }
      waiting.delete(id);
      if ('error' in message) {
        pending.reject(new Error('the CLI replied with an error'));
      } else {
        pending.resolve(message['result']);
      }
    };

    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      unread += chunk;
      for (
        let end = unread.indexOf('\n');
        end !== -1;
        end = unread.indexOf('\n')
      ) {
        receive(unread.slice(0, end));
        unread = unread.slice(end + 1);
      }
    });
    child.on('error', () => finish(null));
    child.on('close', () => finish(null));
    child.stdin.on('error', () => finish(null));

    const rpc: StdioRpc = {
      request: (method, params) =>
        new Promise<unknown>((resolveReply, rejectReply) => {
          const id = nextId++;
          waiting.set(id, { resolve: resolveReply, reject: rejectReply });
          child.stdin.write(JSON.stringify({ id, method, params }) + '\n');
        }),
      notify: (method, params) => {
        child.stdin.write(JSON.stringify({ method, params }) + '\n');
      },
    };
    probe.ask(rpc).then(finish, () => finish(null));
  });
}

interface LoginAnswer {
  loggedIn: boolean | null;
  account: CliAccount | null;
  unreadable?: boolean;
}

const UNKNOWN_LOGIN: LoginAnswer = { loggedIn: null, account: null };

function answerOf(probe: LoginProbe, reply: LoginReply): LoginAnswer {
  const loggedIn = probe.read(reply);
  return {
    loggedIn,
    account: loggedIn === true ? (probe.account?.(reply) ?? null) : null,
  };
}

/**
 * Whether each named configuration's ACCOUNT is signed in, keyed by directory.
 *
 * Empty for a CLI whose config directory does not carry the account, which is
 * the honest answer rather than N copies of the default profile's. It is what
 * lets a configuration row offer ONE verb — Sign in or Sign out — instead of
 * both side by side, which is what got reported ("why do we need two login
 * buttons"): with nothing able to say whether a profile was signed in, the row
 * drew both and left the user to guess.
 */
async function probeProfileLogins(
  kind: CliKind,
  path: string,
  settings: Settings,
  security: SecurityRunner | null,
): Promise<{
  logins: Record<string, boolean | null>;
  accounts: Record<string, CliAccount | null>;
  unreadable: string[];
}> {
  if (descriptorFor(kind).loginProbe?.profileEnv === undefined) {
    return { logins: {}, accounts: {}, unreadable: [] };
  }
  const answers = await Promise.all(
    profileDirs(kind, settings).map(
      async (dir) =>
        [dir, await probeLogin(kind, path, security, dir)] as const,
    ),
  );
  return {
    logins: Object.fromEntries(
      answers.map(([dir, answer]) => [dir, answer.loggedIn]),
    ),
    accounts: Object.fromEntries(
      answers.map(([dir, answer]) => [dir, answer.account]),
    ),
    unreadable: answers
      .filter(([, answer]) => answer.unreadable)
      .map(([dir]) => dir),
  };
}

/**
 * The named configurations' directories that are THIS CLI's: a directory
 * belongs to one CLI, and another's probed under it would answer for nobody.
 */
function profileDirs(kind: CliKind, settings: Settings): string[] {
  return [
    ...new Set(
      settings.configProfiles
        .filter((profile) => profile.agent === kind)
        .map((profile) => profile.dir),
    ),
  ];
}

interface HeldDetection {
  key: string;
  at: number;
  answer: Promise<CliDetection[]>;
}

let held: HeldDetection | null = null;

type DetectionListener = (detections: CliDetection[], at: number) => void;

const detectionListeners = new Set<DetectionListener>();

/** Told of every detection that answered, whoever asked for it, with when it began. */
export function onClisDetected(listener: DetectionListener): () => void {
  detectionListeners.add(listener);
  return () => {
    detectionListeners.delete(listener);
  };
}

/** What decides the answer besides the machine itself. */
function detectionKey(settings: Settings): string {
  return JSON.stringify([settings.cliPaths, settings.configProfiles]);
}

/**
 * {@link detectClis} answered from the last detection while it is younger than
 * `maxAgeMs` and asked under the same paths and profiles, so a page that reads
 * every member's sign-in on open spawns no probe of its own. A detection still
 * running is joined. Without `maxAgeMs` it detects afresh, and that answer is
 * the one later reads are served.
 */
export function detectClisCached(
  settings: Settings,
  maxAgeMs?: number,
  now: () => number = Date.now,
  detect: (settings: Settings) => Promise<CliDetection[]> = detectClis,
): Promise<CliDetection[]> {
  return heldDetection(settings, maxAgeMs, now, detect).answer;
}

/** {@link detectClisCached} with when the detection it answers from began. */
export async function readClis(
  settings: Settings,
  maxAgeMs: number,
): Promise<{ detections: CliDetection[]; at: number }> {
  const { answer, at } = heldDetection(
    settings,
    maxAgeMs,
    Date.now,
    detectClis,
  );
  return { detections: await answer, at };
}

function heldDetection(
  settings: Settings,
  maxAgeMs: number | undefined,
  now: () => number,
  detect: (settings: Settings) => Promise<CliDetection[]>,
): HeldDetection {
  const key = detectionKey(settings);
  if (
    maxAgeMs !== undefined &&
    held !== null &&
    held.key === key &&
    now() - held.at < maxAgeMs
  ) {
    return held;
  }
  const entry: HeldDetection = {
    key,
    at: now(),
    answer: detect(settings),
  };
  held = entry;
  entry.answer.then(
    (detections) => {
      for (const listener of detectionListeners) {
        listener(detections, entry.at);
      }
    },
    () => {
      if (held === entry) {
        held = null;
      }
    },
  );
  return entry;
}

/** The last detection made, or null when there is none; never starts a probe. */
export function lastDetection(): Promise<CliDetection[]> | null {
  return held?.answer ?? null;
}

/**
 * Probe the host for each supported CLI agent (path, reported version, and
 * whether it reports itself signed in).
 */
export async function detectClis(
  settings: Settings,
  security: SecurityRunner | null = process.platform === 'darwin'
    ? runSecurity
    : null,
): Promise<CliDetection[]> {
  // A CLI that is a node script runs only once PATH can find `node`, and the
  // first detection is asked for while launch is still adopting it.
  await loginShellPathSettled();
  return Promise.all(
    CLI_KINDS.map(async (kind): Promise<CliDetection> => {
      const path = resolveBinary(kind, settings.cliPaths[kind]);
      if (!path) {
        return {
          kind,
          found: false,
          path: null,
          version: null,
          loggedIn: null,
          profileLogins: {},
          account: null,
          profileAccounts: {},
          update: UNKNOWN_CLI_UPDATE,
        };
      }
      // The probes are independent reads of the same binary, so they run
      // together rather than adding another serial 5s worst case to startup.
      // The update probe is handed the version as a PROMISE: only a probe that
      // reads a recorded check against it waits on it.
      const versionRead = probeVersion(kind, path);
      const [version, login, profiles, update] = await Promise.all([
        versionRead,
        probeLogin(kind, path, security),
        probeProfileLogins(kind, path, settings, security),
        probeUpdate(kind, path, {
          version: versionRead,
          configDirs: profileDirs(kind, settings),
        }),
      ]);
      return {
        kind,
        found: version !== null,
        path,
        version,
        loggedIn: login.loggedIn,
        profileLogins: profiles.logins,
        account: login.account,
        profileAccounts: profiles.accounts,
        ...(login.unreadable ? { loginUnreadable: true } : {}),
        ...(profiles.unreadable.length > 0
          ? { unreadableProfiles: profiles.unreadable }
          : {}),
        update,
      };
    }),
  );
}
