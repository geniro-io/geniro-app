/**
 * The contract between this app and a Geniro running without a window on a
 * machine of the user's own. The page a machine's window shows comes from that
 * machine, so the two meet in a few places only: what the `geniro` command
 * answers over SSH, the gateway's identity route and pairing. A change that
 * breaks one of them raises {@link MACHINE_PROTOCOL}; nothing else does.
 */

export const MACHINE_PROTOCOL = 1;

/** A chat's `location` on a machine is this and its id. TWIN: `MACHINE_LOCATION_PREFIX` in the daemon's `machines.types.ts`. */
export const MACHINE_LOCATION_PREFIX = 'machine:';

/** The gateway route that says which Geniro answers here; a server's gateway only. */
export const MACHINE_ROUTE_IDENTITY = '/__geniro/identity';

/** The meta tag a server puts into its page: the name to show instead of "your Mac". */
export const HOST_NAME_META = 'geniro-host-name';

/** Present in the page when the session that asked for it was handed out over SSH. */
export const OWNER_META = 'geniro-owner';
/** The port a server's gateway listens on, on its loopback address only. */
export const MACHINE_DEFAULT_PORT = 47617;

/**
 * Asks a server's main process to sign commits by its owner's name where git
 * there has none; answers whether it has one now.
 * TWIN: `GIT_CHANNEL` in `apps/daemon/src/v1/machine-setup/services/machine-setup.service.ts`.
 */
export const GIT_IDENTITY_CHANNEL = 'geniro:adoptGitIdentity';

export interface GitIdentity {
  name: string;
  email: string;
}

export const MAX_MACHINES = 20;
export const MACHINE_NAME_MAX = 60;
export const MACHINE_ADDRESS_MAX = 255;
/** Room for a line broken up by a terminal or a chat. */
export const MACHINE_LINE_MAX = 1_000;

/** Who made a machine, one word for each folder of `main/machines/`. */
export type MachineKind = 'own-server';

/**
 * How this Mac is let in: by the user's own `ssh`, keys and configuration, or
 * by a key Geniro made for this machine alone. The key itself is in the
 * Keychain; here stands its name, and the server's own key, by which it is
 * recognised before anything is sent.
 */
export type MachineAccess =
  { by: 'user-ssh' } | { by: 'geniro-key'; keyId: string; hostKey: string };

/** A machine the user added, as settings.json keeps it. Never a key or a password. */
export interface Machine {
  id: string;
  kind: MachineKind;
  name: string;
  /** `user@host`, `user@host:port`, or for the user's own `ssh` whatever they write after it. */
  address: string;
  access: MachineAccess;
  /** The permanent id of the Geniro found there when it was added. */
  geniroId: string;
}

/** Which Geniro answers, before anything else is sent to it. */
export interface MachineIdentity {
  geniroId: string;
  protocol: number;
  version: string;
  /** git there has no name and email, so what an agent left uncommitted cannot be put on its branch. Unset by an older one. */
  needsGitIdentity?: boolean;
}

/**
 * What `geniro pair --json` prints for the app that asked over SSH: a session
 * of its own, so no code is typed and nobody guessing codes at a public
 * address can lock the owner out.
 */
export interface MachinePairing extends MachineIdentity {
  port: number;
  sessionToken: string;
}

/** What `geniro status --json` prints. */
export interface MachineServiceStatus {
  /** Null while its service still starts. */
  identity: MachineIdentity | null;
  /** Its gateway's port, on its own loopback address. */
  port: number;
  /** What it calls itself, for the list of machines. */
  hostName: string;
  proxyHosts: readonly string[];
  /** Why the service cannot work yet, or null. */
  problem: string | null;
}

export type MachineStatus =
  | 'unchecked'
  | 'connecting'
  | 'ready'
  | 'no-answer'
  | 'needs-update'
  | 'updating'
  | 'app-needs-update'
  | 'other-geniro';

export interface MachineView extends Machine {
  status: MachineStatus;
  version: string | null;
  /** One sentence for the user: why the machine cannot be opened, or what it needs while it can. Null while the state says it all. */
  problem: string | null;
  /** While it does not answer: its last answer, or when it was first tried without one. */
  silentSince: string | null;
  /** A command for the user's terminal that fixes {@link problem}, when there is one. */
  fix: string | null;
}

/**
 * A machine as the daemon starts and follows chats there by.
 *
 * TWIN: `MachineLinkSchema` in `apps/daemon/src/v1/machines/machines.types.ts`.
 */
export interface MachineLink {
  id: string;
  name: string;
  geniroId: string;
  state: 'ready' | 'connecting' | 'no-answer' | 'needs-update';
  silentSince: string | null;
  /** The port of this Mac its window asks. */
  port: number | null;
  /** The session of its window. In memory only. */
  session: string | null;
}

/** The files of settings and keys of a folder that git does not hold: a chat on a machine gets them when the user said so for the project. */
export interface MachineFiles {
  /** The project's own folder, which the answer is kept for. */
  project: string;
  /** Paths of the files there are now. */
  files: string[];
  /** Null until the user was asked. */
  allowed: boolean | null;
}

/** Projects whose answer about {@link MachineFiles} is kept. */
export const MAX_MACHINE_FILE_ANSWERS = 500;

/** What is asked about a chat's folder and its pull requests, each of the machine the chat runs on: the folder is there, and so is the login the pull request was opened with. */
export const FOLDER_METHODS = [
  'getGitInfo',
  'getGitStamp',
  'getGitHead',
  'getChangesSince',
  'getChangesTotals',
  'listCommits',
  'listWorktrees',
  'readFileLines',
  'getPullRequestsByRef',
  'getPullRequestChanges',
  'getPullRequestCommits',
] as const;
export type FolderMethod = (typeof FOLDER_METHODS)[number];

/** A start on a machine may have a whole repository to clone. Past the daemon's own `PLACE_TIMEOUT_MS`. */
export const MACHINE_START_TIMEOUT_MS = 17 * 60_000;

export interface AddMachineInput {
  /** The line `geniro connect` printed, or what the user writes after `ssh`. */
  line: string;
  /** What the user writes after `ssh`, asked for when the address in the line leads nowhere from here. */
  address: string | null;
}

export type AddMachineResult =
  | { ok: true; machine: MachineView }
  | {
      ok: false;
      problem: string;
      fix: string | null;
      /** The line is good and this Mac cannot find the way: only the address is missing. */
      needsAddress: boolean;
    };

/** What Remove could not take back; the machine is off the list all the same. */
export interface RemovedMachine {
  /** The machine did not say that it lets this Mac in no more: what ends that, run there. Null when it did. */
  accessCommand: string | null;
  /** The name of the key of this Mac that the Keychain did not let go of. */
  keyKept: string | null;
  /** The sign-ins this Mac gave the machine may still stand there: it did not answer. */
  signInsLeft: boolean;
  /** They stay there, since the machine lets another Mac in. */
  signInsStay: boolean;
  /** Why the machine, which answered, could not yet erase them. */
  signInsProblem: string | null;
  /** Sign-ins the machine answered that it could not erase. */
  notErased: string[];
  /** What chats there wrote and this Mac has not got: the machine keeps it. */
  unreturned: string[];
}

/**
 * A sign-in erased from a server whose vendor did not confirm that it ended,
 * kept until the user presses Done. It names no token and no account.
 */
export interface UnendedSignIn {
  /** The record's own, so Done takes out one. */
  id: string;
  /** Which sign-in, as `MachineLogin.id` names it. */
  signIn: string;
  /** The server's name in the list at the time. */
  machine: string;
  /** When it was erased there. */
  at: string;
}
export const MAX_UNENDED_SIGN_INS = 50;

/** The version of a build nobody released; there is nothing to download for it. */
const UNRELEASED = '0.1.0';
const INSTALLER =
  'https://raw.githubusercontent.com/geniro-io/geniro-app/TAG/scripts/install.sh';

/** What puts this app's own version of Geniro on a Linux machine: typed there, or null when there is nothing published. */
export function serverInstallCommand(appVersion: string): string | null {
  if (appVersion === UNRELEASED) {
    return null;
  }
  const tag = `v${appVersion}`;
  return `curl -fsSL ${INSTALLER.replace('TAG', tag)} | GENIRO_VERSION=${tag} bash`;
}

/** The same from a checkout of the source, typed on this Mac. */
export function serverInstallFromSource(address: string): string {
  return `node scripts/server-install.mjs ${address}`;
}

const PORT = /^\d{1,5}$/;
const HOST = /^[A-Za-z0-9_](?:[A-Za-z0-9._-]*[A-Za-z0-9_])?$/;
const IPV6 = /^[0-9A-Fa-f:.]*:[0-9A-Fa-f:.]*$/;
/** `[fe80::1]:22`, or `host:22`; the port may be missing. */
const HOST_AND_PORT = /^(?:\[([^\]]+)\]|([^:]*))(?::(.*))?$/;
const USER = /^[A-Za-z0-9_][A-Za-z0-9._-]*$/;

export interface SshTarget {
  /** `user@host` or a Host of the user's ssh config; never starts with a dash. */
  destination: string;
  port: number | null;
}

/** The address as `ssh` arguments, or null for one that is not an address. */
export function parseSshAddress(address: string): SshTarget | null {
  const bare = address.trim().replace(/^ssh:\/\//, '');
  const [user, rest, ...more] = bare.includes('@')
    ? bare.split('@')
    : [null, bare];
  if (
    rest === undefined ||
    more.length > 0 ||
    (user !== null && !USER.test(user ?? ''))
  ) {
    return null;
  }
  const [, bracketed, plain = '', port] = HOST_AND_PORT.exec(rest) ?? [];
  const host = bracketed ?? plain;
  if (!(bracketed === undefined ? HOST : IPV6).test(host)) {
    return null;
  }
  if (
    port !== undefined &&
    (!PORT.test(port) || Number(port) < 1 || Number(port) > 65_535)
  ) {
    return null;
  }
  return {
    destination: user === null ? host : `${user}@${host}`,
    port: port === undefined ? null : Number(port),
  };
}

/** `host:port` as an address writes it: brackets around IPv6, no port that goes without saying. */
export function hostAndPort(host: string, port: number): string {
  const named = host.includes(':') ? `[${host}]` : host;
  return port === 22 ? named : `${named}:${port}`;
}
