/**
 * The contract between this app and a Geniro running without a window on a
 * machine of the user's own. The page a machine's window shows comes from that
 * machine, so the two meet in a few places only: what the `geniro` command
 * answers over SSH, the gateway's identity route and pairing. A change that
 * breaks one of them raises {@link MACHINE_PROTOCOL}; nothing else does.
 */

export const MACHINE_PROTOCOL = 1;

/** The gateway route that says which Geniro answers here; a server's gateway only. */
export const MACHINE_ROUTE_IDENTITY = '/__geniro/identity';

/** The meta tag a server puts into its page: the name to show instead of "your Mac". */
export const HOST_NAME_META = 'geniro-host-name';

/** Present in the page when the session that asked for it was handed out over SSH. */
export const OWNER_META = 'geniro-owner';
/** The port a server's gateway listens on, on its loopback address only. */
export const MACHINE_DEFAULT_PORT = 47617;

export const MAX_MACHINES = 20;
export const MACHINE_NAME_MAX = 60;
export const MACHINE_ADDRESS_MAX = 255;

/** A machine the user added, as settings.json keeps it. Never a key or a password. */
export interface Machine {
  id: string;
  name: string;
  /** What the user's own `ssh` is given: `user@host`, `ssh://user@host:port` or a Host of their ssh config. */
  address: string;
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
  /** Which archive updates it, one of {@link MACHINE_ARCHIVES}. */
  arch: string;
  proxyHosts: readonly string[];
  /** Why the service cannot work yet, or null. */
  problem: string | null;
}

/** The Linux archives a release carries; the name of one is never taken from what a machine says. */
export const MACHINE_ARCHIVES = ['arm64', 'x64'] as const;
export type MachineArchive = (typeof MACHINE_ARCHIVES)[number];

export type MachineStatus =
  | 'unchecked'
  | 'connecting'
  | 'ready'
  | 'no-answer'
  | 'needs-update'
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

/**
 * Where another machine gets a folder's code.
 *
 * TWIN: `RepositorySourceSchema` in `apps/daemon/src/v1/agents/chat.types.ts`.
 */
export interface RepositorySource {
  /** The folder's `origin`, with no login in it. */
  repositoryUrl: string | null;
  ref: string | null;
  /** `origin` has that branch with every commit made here. */
  pushed: boolean;
  /** Where in the repository the folder is; empty for its root. */
  folder: string;
}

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
  name: string;
  address: string;
}

export type AddMachineResult =
  | { ok: true; machine: MachineView }
  | { ok: false; problem: string; fix: string | null };

const PORT = /^\d{1,5}$/;
const HOST = /^[A-Za-z0-9_](?:[A-Za-z0-9._-]*[A-Za-z0-9_])?$/;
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
  const [host = '', port, ...extra] = rest.split(':');
  if (!HOST.test(host) || extra.length > 0) {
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
