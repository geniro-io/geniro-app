import type { CliAccount, CliKind, CliNotice } from '../../shared/contracts';

/**
 * Everything the Electron MAIN process knows about ONE agent CLI — the facts
 * its own probes need before any daemon exists (`detectClis` runs during
 * onboarding, with no `DaemonHandle`). The daemon's twin is that CLI's
 * `AdapterConfig`; the two apps share no code, so a fact a probe here needs
 * lives in that CLI's descriptor file and nowhere else in main. Nothing in
 * `cli-detect.ts`, `cli-update.ts` or `probe-env.ts` names a CLI.
 */
export interface CliAgentDescriptor {
  readonly kind: CliKind;
  /**
   * Env names this CLI OWNS — its credentials and the inherited settings that
   * identify its session. Withheld from every OTHER CLI's probe child and kept
   * for its own (`probe-env.ts`).
   *
   * TWIN PARSER: the daemon's `AdapterConfig.auth.isolatedEnvKeys` for the same
   * CLI. A credential added on either side belongs on the other.
   */
  readonly ownEnvKeys: readonly string[];
  /** Where it keeps a sign-in in a file, as `folder/name`. Such a file never leaves this computer. */
  readonly signInFiles: readonly string[];
  /**
   * How to ask this CLI whether it is signed in, or null when it cannot be
   * asked — its card then reports `loggedIn: null` (unknown), never "signed
   * out", which would send a signed-in user to a control that fixes nothing.
   */
  readonly loginProbe: LoginProbe | null;
  /**
   * How to learn the newest version WITHOUT installing it — or, measured, why
   * this CLI cannot be asked, said on its card rather than left as a blank a
   * reader would take for "you are up to date".
   */
  readonly latestProbe:
    LatestProbe | RecordedLatestProbe | { readonly unavailableReason: string };
  /** The argv that runs this CLI's own updater. */
  readonly updateArgs: readonly string[];
  /** How to put this CLI on a machine that does not have it. */
  readonly installer: CliInstaller;
  /**
   * Whether a file found under this CLI's name is another program, passed over
   * as if absent.
   *
   * TWIN: the daemon's `AdapterConfig.isForeignBinary` for the same CLI.
   */
  readonly isForeignBinary?: (path: string) => boolean;
  /** What to say on the card while another program holds the name; null to read as plainly not installed. */
  readonly foreignNotice?: (env: NodeJS.ProcessEnv) => CliNotice | null;
}

/**
 * The vendor's OWN one-line installer — the `curl -fsSL <url> | <shell>` its
 * docs lead with — run exactly as the user would run it in a terminal.
 *
 * Never a package manager: brew and npm are each missing on some Macs, and the
 * button exists for the machine that has nothing. Every installer measured
 * (2026-10-09) needs neither sudo nor node, and puts the binary in
 * `~/.local/bin`, which `resolve-binary.ts` already searches — so detection
 * finds the new CLI with no path for geniro to remember.
 */
export interface CliInstaller {
  /** The vendor's script. A constant, never config — it is what runs. */
  readonly url: string;
  /** The interpreter the vendor's own one-liner pipes the script into. */
  readonly shell: '/bin/bash' | '/bin/sh';
  /**
   * Extra environment for the script — the vendor's own switches, e.g. the
   * one that skips a `[y/N]` prompt nobody is there to answer.
   */
  readonly env?: Readonly<Record<string, string>>;
}

/** What a CLI printed to one login-state question. */
export interface LoginReply {
  stdout: string;
  stderr: string;
  exitCode: number;
}

/** One login-state question put to a CLI binary. */
export interface LoginProbe {
  readonly args: readonly string[];
  /**
   * The answer read out of the reply: true/false when the CLI said, null when
   * it did not. `exitCode` is passed because some CLIs answer "signed out" by
   * exiting non-zero, and `stderr` because some write their status there; a
   * reader that cannot tell must answer null.
   */
  readonly read: (reply: LoginReply) => boolean | null;
  /**
   * Which account a signed-in reply names, from the same reply — never a token
   * or a credential file. Asked only when {@link read} said true. The address
   * is read through {@link emailAddress}.
   */
  readonly account?: (reply: LoginReply) => CliAccount | null;
  /**
   * An account a CLI names only through its own JSON-RPC API, asked when
   * {@link read} said true, under the same env. cli-detect spawns `args` and
   * hands `ask` the exchange; an email it returns replaces the {@link account}
   * reading, anything else keeps it.
   */
  readonly accountProbe?: AccountProbe;
  /**
   * The env that runs this CLI under one named configuration's ACCOUNT, so one
   * probe per configuration answers whether THAT account is signed in.
   *
   * TWIN PARSER: the daemon adapter's `configDirEnv` for the same CLI.
   */
  readonly profileEnv?: (dir: string) => Record<string, string>;
  /** The Keychain item the CLI reads under the probe's env; null when the login is kept elsewhere. */
  readonly savedLogin?: (
    configDir: string | null,
    env: NodeJS.ProcessEnv,
  ) => SavedLoginItem | null;
}

export interface SavedLoginItem {
  readonly service: string;
  readonly account: string;
}

/** One JSON-RPC exchange over a CLI child's stdio: newline-delimited JSON. */
export interface StdioRpc {
  /** Resolves with the reply's `result`; rejects on an `error` reply or when the child ends first. */
  request(method: string, params?: unknown): Promise<unknown>;
  /** A message that expects no reply. */
  notify(method: string, params?: unknown): void;
}

/** An account asked of a CLI's own JSON-RPC API. */
export interface AccountProbe {
  readonly args: readonly string[];
  readonly ask: (rpc: StdioRpc) => Promise<CliAccount | null>;
}

/** One "is there a newer version" question put to a CLI binary. */
export interface LatestProbe {
  readonly args: readonly string[];
  /**
   * `available` true/false only when the CLI vouched for the answer, null
   * otherwise — never derived by comparing two version strings, whose ordering
   * is the vendor's.
   */
  readonly read: (stdout: string) => {
    available: boolean | null;
    latestVersion: string | null;
  };
}

/**
 * A CLI with no check-only command that nonetheless RECORDS its own last check
 * in a file under its config home — so the answer is read off disk, and geniro
 * asks no server anything (the CLI did, on its own schedule).
 *
 * Every config home the user runs the CLI under is consulted and the freshest
 * record wins: the binary is one, so any profile's check is about it.
 */
export interface RecordedLatestProbe {
  /** The record's path for one config home; null is the CLI's own default. */
  readonly recordPath: (
    configHome: string | null,
    env: NodeJS.ProcessEnv,
    userHome: string,
  ) => string;
  /**
   * One record read against the installed `--version` line, or null when the
   * record is not one. `available` is null when the CLI's OWN comparison could
   * not order the two — the one case where comparing version strings is
   * allowed is mirroring the rule the vendor's own code applies to them.
   */
  readonly read: (
    record: string,
    installedVersion: string,
  ) => {
    available: boolean | null;
    latestVersion: string;
    checkedAt: number;
  } | null;
  /**
   * How long a record saying "nothing newer" is believed — the CLI's own
   * re-check interval. A "newer exists" answer needs no such bound: it is
   * read against the INSTALLED version, so updating is what retires it.
   */
  readonly freshForMs: number;
  /** Said on the card when no record answers — none, or a stale one. */
  readonly unansweredReason: string;
}

/** The whole address, trimmed; null for anything that is not an address. */
export function emailAddress(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const address = value.trim();
  const at = address.lastIndexOf('@');
  if (at <= 0 || at === address.length - 1 || /\s/.test(address)) {
    return null;
  }
  return address;
}

/** An account from its parts, or null when none of them is known. */
export function cliAccount(account: CliAccount): CliAccount | null {
  return account.email === null &&
    account.organization === null &&
    account.plan === null
    ? null
    : account;
}

/** A non-empty string field of a parsed reply, else null. */
export function textField(
  row: Record<string, unknown> | null | undefined,
  field: string,
): string | null {
  const value = row?.[field];
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}

/**
 * An organization or team name from a reply, left out when it holds an `@`:
 * a personal account's organization is named after its address
 * (`<email>'s Organization`), which only repeats the address.
 */
export function organizationName(
  row: Record<string, unknown> | null | undefined,
  field: string,
): string | null {
  const name = textField(row, field);
  return name !== null && !name.includes('@') ? name : null;
}

/**
 * The account of a reply shaped `{"userInfo": {"email", "teamName", …}}` —
 * the one cursor-agent's `status` and grok's `whoami` both print. Only the
 * address and the team name are taken; nothing else of `userInfo` is
 * read, logged or kept.
 */
export function readUserInfoAccount({ stdout }: LoginReply): CliAccount | null {
  const row = recordOf(parseJsonObject(stdout)?.['userInfo']);
  return cliAccount({
    email: emailAddress(row?.['email']),
    organization: organizationName(row, 'teamName'),
    plan: null,
  });
}

/** The value as an object record, or null for anything else (arrays included). */
export function recordOf(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/** A CLI's JSON reply as an object, or null when it is not one. */
export function parseJsonObject(
  stdout: string,
): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(stdout);
    return recordOf(parsed);
  } catch {
    return null;
  }
}

/**
 * A login reader over ONE flat boolean field of the CLI's STRUCTURED reply —
 * never its prose, which grows states (cursor's `partially-authenticated`)
 * that match neither wording. A FLAT key, deliberately: a path spelled
 * `'auth.isAuthenticated'` would read `undefined` → null → a card that says
 * ready while signed out.
 *
 * The exit code is deliberately NOT consulted: claude 2.1.280 exits 1 for a
 * signed-out profile with the same well-formed `{"loggedIn": false, …}` body it
 * exits 0 with when signed in, so a reader that treated a non-zero exit as a
 * failed question would turn every signed-out account into UNKNOWN. A reply
 * carrying no such boolean — a crash, a timeout's empty output — is still null.
 */
export function jsonBooleanField(field: string): LoginProbe['read'] {
  return ({ stdout }) => {
    const value = parseJsonObject(stdout)?.[field];
    return typeof value === 'boolean' ? value : null;
  };
}
