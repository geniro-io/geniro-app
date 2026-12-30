import { join } from 'node:path';

/** The GitHub account a project's processes act as, and the folder `gh` and git read it from. */
export interface CodeAccount {
  login: string;
  folder: string;
  /** Why it cannot be used now, in words for the user; null when it can. Its processes are then refused by GitHub, never moved to another account. */
  problem: string | null;
}

/**
 * Names the account's folder for the shells of its processes, whose startup
 * files may export another account's token (`child-kill-guard.ts`), and tells a
 * geniro started from such a shell which variables are not the user's own. Not
 * `GENIRO_`-prefixed: `buildChildEnv` strips those.
 */
export const CODE_ACCOUNT_FOLDER_ENV = '__GENIRO_CODE_ACCOUNT_FOLDER';

/** What a shell's startup files may not change while an account is chosen. */
export const CODE_ACCOUNT_KEYS = [
  'GH_CONFIG_DIR',
  'GH_TOKEN',
  'GITHUB_TOKEN',
] as const;

const GIT_CONFIG_FILE = 'gitconfig';

/**
 * The env that makes `gh` and git act as `account`; empty for none, so a
 * process nobody chose an account for starts exactly as it would without this.
 * `inherited` is what the process gets beside it: git reads a numbered list,
 * and the user's own entries in it stay.
 */
export function codeAccountEnv(
  account: Pick<CodeAccount, 'folder'> | null,
  inherited: NodeJS.ProcessEnv = process.env,
): Record<string, string> {
  if (account === null) {
    return {};
  }
  const entries = Number.parseInt(inherited.GIT_CONFIG_COUNT ?? '', 10) || 0;
  return {
    [CODE_ACCOUNT_FOLDER_ENV]: account.folder,
    GH_CONFIG_DIR: account.folder,
    // Set and empty, which `gh` reads as unset.
    GH_TOKEN: '',
    GITHUB_TOKEN: '',
    GIT_CONFIG_COUNT: String(entries + 1),
    [`GIT_CONFIG_KEY_${entries}`]: 'include.path',
    [`GIT_CONFIG_VALUE_${entries}`]: join(account.folder, GIT_CONFIG_FILE),
  };
}

/** A string as git's own config file quotes it. */
function gitValue(value: string): string {
  return `"${value.replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"`;
}

function shellWord(value: string): string {
  return `'${value.replaceAll("'", "'\\''")}'`;
}

const HTTPS = 'https://github.com/';
const SSH_ADDRESSES = [
  'git@github.com:',
  'ssh://git@github.com/',
  'ssh://git@ssh.github.com:443/',
];
const OWNER_FIRST_LETTERS = [
  ...'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789',
];

/**
 * An account's folder, by file name. No token is in it: `gh` finds the
 * account's own in the Keychain by its name. Where it has none, `gh` would
 * quietly take the active account's instead, so `usable: false` writes one
 * GitHub refuses.
 */
export function codeAccountFiles(
  login: string,
  { gh, usable }: { gh: string | null; usable: boolean },
): Record<string, string> {
  const helper =
    gh === null
      ? []
      : [`\thelper = ${gitValue(`!${shellWord(gh)} auth git-credential`)}`];
  return {
    // Without it `gh` runs its move from old settings, which writes to the Keychain.
    'config.yml': 'version: "1"\n',
    'hosts.yml': [
      'github.com:',
      `    user: ${login}`,
      ...(usable ? [] : ['    oauth_token: signed-out']),
      '    users:',
      `        ${login}:`,
      ...(usable ? [] : ['            oauth_token: signed-out']),
      '',
    ].join('\n'),
    [GIT_CONFIG_FILE]: [
      ...['https://github.com', 'https://gist.github.com'].flatMap((host) => [
        `[credential "${host}"]`,
        // An empty value drops every helper named before it.
        '\thelper =',
        ...helper,
      ]),
      // An SSH key is an account of its own, so its addresses go over https too.
      `[url "${HTTPS}"]`,
      ...SSH_ADDRESSES.map((address) => `\tinsteadOf = ${address}`),
      // The longest match wins: these outrank a user's own rule that sends https to SSH.
      ...OWNER_FIRST_LETTERS.flatMap((letter) => [
        `[url "${HTTPS}${letter}"]`,
        `\tinsteadOf = ${HTTPS}${letter}`,
        `\tpushInsteadOf = ${HTTPS}${letter}`,
      ]),
      '',
    ].join('\n'),
  };
}
