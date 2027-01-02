import { realpathSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, relative, resolve } from 'node:path';

import { AGENT_DESCRIPTORS } from './agents/agent-descriptors';

/** Names a server's file of tokens to the daemon, and to the git readers here. */
export const SERVER_ENV_FILE_ENV = 'GENIRO_SERVER_ENV_FILE';

/** What `geniro login` keeps an access key in on Linux, and `gh` and `glab` their sign-ins. */
const KEPT_IN_CONFIG = [
  join('geniro', 'credentials.json'),
  join('gh', 'hosts.yml'),
  join('glab-cli', 'config.yml'),
];
/** In Geniro's data folder: the sign-ins a server was given, and the rights over the daemon. */
const KEPT_IN_DATA = ['secrets.json', 'daemon.json'];

let dataFolder: string | null = null;
let profileFolders: () => readonly string[] = () => [];

/** Told once, as the app starts: nothing of this folder is shown as a change of a repository. */
export function hideDataFolder(folder: string): void {
  dataFolder = folder;
}

/** Told once, as the app starts: the config folders the user gave the agent apps, each with a sign-in of its own. */
export function guardProfileFolders(folders: () => readonly string[]): void {
  profileFolders = folders;
}

/**
 * Tells the files of a repository whose text no answer of ours may carry, now
 * or as they once stood: a home folder can be a repository too. They are the
 * file a server keeps its agents' tokens in, the logins of the `geniro`, `gh`
 * and `glab` commands wherever the user's shell keeps such files, all of Geniro's data
 * folder but a repository that lies inside it, and whatever opens one of them
 * under another name.
 * TWIN: `isGeniroCredentialFile` in `apps/daemon/src/v1/agents/utils/geniro-own-data.ts`.
 */
export function keyFilesOf(root: string): (path: string) => boolean {
  const known = new Set(
    knownKeyFiles().flatMap((file) => [resolve(file), placeOf(file)]),
  );
  const hidden =
    dataFolder === null || isInside(root, placeOf(dataFolder))
      ? null
      : placeOf(dataFolder);
  return (path) =>
    [resolve(path), whereItStood(path)].some(isKeptInConfig) ||
    known.has(resolve(path)) ||
    known.has(placeOf(path)) ||
    (hidden !== null && isInside(path, hidden));
}

function knownKeyFiles(): string[] {
  return [
    process.env[SERVER_ENV_FILE_ENV],
    ...[process.env.XDG_CONFIG_HOME, join(homedir(), '.config')].flatMap(
      (folder) => KEPT_IN_CONFIG.map((name) => folder && join(folder, name)),
    ),
    process.env.GH_CONFIG_DIR && join(process.env.GH_CONFIG_DIR, 'hosts.yml'),
    process.env.GLAB_CONFIG_DIR &&
      join(process.env.GLAB_CONFIG_DIR, 'config.yml'),
    ...KEPT_IN_DATA.map((name) => dataFolder && join(dataFolder, name)),
  ].filter((file): file is string => Boolean(file));
}

/** Keys and sign-ins of other programs, in the user's home. */
const KEPT_AT_HOME = [
  '.ssh',
  '.gnupg',
  '.netrc',
  '.git-credentials',
  '.aws/credentials',
  '.docker/config.json',
  '.kube/config',
];

/**
 * Tells the paths of a folder that no code takes along to another computer:
 * the sign-in files of the agent apps wherever they lie, and the user's keys
 * and Geniro's data when the folder holds the real ones, under any name. Said
 * by the path alone, so a whole repository can be asked about.
 */
export function neverSentOf(root: string): (path: string) => boolean {
  const names = [
    ...Object.values(AGENT_DESCRIPTORS).flatMap(
      ({ signInFiles }) => signInFiles,
    ),
    ...KEPT_IN_CONFIG,
  ].map(spelled);
  const real = realOf(root);
  const places = [...keyPlaces(), ...(dataFolder === null ? [] : [dataFolder])]
    .map((place) => relative(real, realOf(place)))
    .filter((place) => place !== '' && !place.startsWith('..'))
    .map(spelled);
  return (path) => {
    const asked = spelled(path);
    return (
      names.some((name) => asked === name || asked.endsWith(`/${name}`)) ||
      places.some((place) => asked === place || asked.startsWith(`${place}/`))
    );
  };
}

/** Tells a folder that is Geniro's own data, or a folder of keys, or lies in one: nothing of it goes anywhere. */
export function isKeyFolder(root: string): boolean {
  const real = realOf(root);
  return (
    (dataFolder !== null && spelled(realOf(dataFolder)) === spelled(real)) ||
    keyPlaces().some((place) =>
      `${spelled(real)}/`.startsWith(`${spelled(realOf(place))}/`),
    )
  );
}

function keyPlaces(): string[] {
  return [
    ...knownKeyFiles(),
    ...KEPT_AT_HOME.map((name) => join(homedir(), name)),
    ...signInPlaces(),
  ];
}

/** The sign-in files of the agent apps where they really are: in their own folders, and in every config folder in use. */
function signInPlaces(): string[] {
  const chosen = profileFolders();
  return Object.values(AGENT_DESCRIPTORS).flatMap(
    ({ signInFiles, loginProbe }) => {
      const inherited = Object.entries(loginProbe?.profileEnv?.('its') ?? {})
        .filter(([name, folder]) => folder === 'its' && name !== 'HOME')
        .map(([name]) => process.env[name])
        .filter((folder): folder is string => Boolean(folder));
      return signInFiles.flatMap((file) => [
        join(homedir(), file),
        ...[...inherited, ...chosen].flatMap((folder) => [
          join(folder, file),
          join(folder, basename(file)),
        ]),
      ]);
    },
  );
}

/** One name for every spelling a Mac opens the same file by. */
function spelled(path: string): string {
  return path.normalize('NFC').toLowerCase();
}

function realOf(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    return whereItStood(resolve(path));
  }
}

function isKeptInConfig(path: string): boolean {
  return KEPT_IN_CONFIG.some((name) => path.endsWith(`/${name}`));
}

/** Told by the folders it opens through: one folder has several names on macOS. */
function isInside(path: string, folder: string): boolean {
  for (let at = resolve(path); ; at = dirname(at)) {
    if (placeOf(at) === folder) {
      return true;
    }
    if (dirname(at) === at) {
      return false;
    }
  }
}

function placeOf(path: string): string {
  try {
    const { dev, ino } = statSync(path, { bigint: true });
    return `${dev}:${ino}`;
  } catch {
    return whereItStood(path);
  }
}

/** A file gone from the disk still stands in the history of a repository, under the real path of the nearest folder left. */
function whereItStood(path: string): string {
  const folder = dirname(path);
  try {
    return join(realpathSync(folder), basename(path));
  } catch {
    return folder === path ? path : join(whereItStood(folder), basename(path));
  }
}
