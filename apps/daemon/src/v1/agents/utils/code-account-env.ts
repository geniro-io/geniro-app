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

/** In an account's folder: git's settings, and the `gh` first on its processes' PATH. */
export const CODE_ACCOUNT_GIT_CONFIG = 'gitconfig';
export const CODE_ACCOUNT_BIN = 'bin';
const GH_FILE = `${CODE_ACCOUNT_BIN}/gh`;

/**
 * `gh` waits this long for the Keychain (60 s since 2.103) and then says what it
 * says of an account that is signed out. Only a sooner answer means that.
 */
export const GH_KEYCHAIN_WAIT_MS = 3_000;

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
    [`GIT_CONFIG_VALUE_${entries}`]: join(
      account.folder,
      CODE_ACCOUNT_GIT_CONFIG,
    ),
  };
}

/**
 * Shell lines, for sh, bash and zsh, that set an account's variables from its
 * folder. Run after the user's own startup files, which may export a token of
 * another account or number git's entries anew; those entries stay, before ours.
 */
export function codeAccountShellLines(): string[] {
  const folder = `$${CODE_ACCOUNT_FOLDER_ENV}`;
  const last = '__geniro_last';
  const count = '__geniro_count';
  return [
    `if [ -n "${'$'}{${CODE_ACCOUNT_FOLDER_ENV}:-}" ]; then`,
    `  export GH_CONFIG_DIR="${folder}" GH_TOKEN= GITHUB_TOKEN=`,
    `  case "$PATH" in "${folder}/${CODE_ACCOUNT_BIN}":*) ;; *) PATH="${folder}/${CODE_ACCOUNT_BIN}:$PATH" ;; esac`,
    `  ${count}="${'$'}{GIT_CONFIG_COUNT:-0}"`,
    `  case "$${count}" in ''|*[!0-9]*) ${count}=0 ;; esac`,
    `  ${last}=`,
    `  if [ "$${count}" -gt 0 ]; then eval "${last}=\\${'$'}{GIT_CONFIG_VALUE_$((${count} - 1)):-}"; fi`,
    `  if [ "$${last}" != "${folder}/${CODE_ACCOUNT_GIT_CONFIG}" ]; then`,
    `    export "GIT_CONFIG_KEY_$${count}=include.path" "GIT_CONFIG_VALUE_$${count}=${folder}/${CODE_ACCOUNT_GIT_CONFIG}" "GIT_CONFIG_COUNT=$((${count} + 1))"`,
    '  fi',
    `  unset ${last} ${count}`,
    'fi',
  ];
}

/** A string as git's own config file quotes it. */
function gitValue(value: string): string {
  return `"${value.replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"`;
}

function shellWord(value: string): string {
  return `'${value.replaceAll("'", "'\\''")}'`;
}

/**
 * The `gh` an account's processes and git run: the one Geniro checked, whatever
 * else is on PATH. It asks for the account's own token by name before every
 * call, since `gh` answers for an account without one with the active account's;
 * the token itself is thrown away. Looking never renews it, which the call
 * itself does when it has to; only a `gh` that knows no such flag is asked
 * without. So this step may be killed: `gh` killed while it renews a login loses it.
 */
function ghScript(
  { login, folder }: Pick<CodeAccount, 'login' | 'folder'>,
  gh: string | null,
): string {
  const ask = `${shellWord(gh ?? '')} auth token --hostname github.com --user ${shellWord(login)}`;
  const refuse = (why: string): string =>
    `printf '%s\\n' ${shellWord(`geniro: ${why}`)} >&2; exit 1`;
  return [
    '#!/bin/sh',
    ...(gh === null
      ? [refuse('gh is not installed')]
      : [
          `export GH_CONFIG_DIR=${shellWord(folder)} GH_TOKEN= GITHUB_TOKEN=`,
          '__geniro_asked=$(date +%s)',
          `__geniro_said=$(${ask} --no-refresh 2>&1 >/dev/null) || case "$__geniro_said" in *'unknown flag'*) __geniro_said=$(${ask} 2>&1 >/dev/null) ;; *) false ;; esac || {`,
          `  case "$__geniro_said" in *'no oauth token found'*) if [ $(($(date +%s) - __geniro_asked)) -lt ${GH_KEYCHAIN_WAIT_MS / 1000} ]; then ${refuse(`the GitHub account ${login} is signed out, so gh was not run`)}; fi ;; esac`,
          `  ${refuse(`gh did not say whether the GitHub account ${login} is signed in, so it was not run`)}`,
          '}',
          `exec ${shellWord(gh)} "$@"`,
        ]),
    '',
  ].join('\n');
}

/**
 * Asked only when the helper before it gave no login, and ends git there: it
 * would otherwise go on to an askpass program or a prompt, which may answer
 * with another account.
 */
const QUIT_HELPER = '!echo quit=true;:';

const HTTPS = 'https://github.com/';
const SSH_ADDRESSES = [
  'git@github.com:',
  'ssh://git@github.com/',
  'ssh://git@github.com:22/',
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
  { login, folder }: Pick<CodeAccount, 'login' | 'folder'>,
  { gh, usable }: { gh: string | null; usable: boolean },
): Record<string, string> {
  const helper = `!${shellWord(join(folder, GH_FILE))} auth git-credential`;
  return {
    [GH_FILE]: ghScript({ login, folder }, gh),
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
    [CODE_ACCOUNT_GIT_CONFIG]: [
      ...['https://github.com', 'https://gist.github.com'].flatMap((host) => [
        `[credential "${host}"]`,
        // An empty value drops every helper named before it.
        '\thelper =',
        `\thelper = ${gitValue(helper)}`,
        `\thelper = ${gitValue(QUIT_HELPER)}`,
        // Each alone keeps git from sending a login out of ~/.netrc: the second
        // where git is older than 2.46 or a repository turns the first off.
        `[http "${host}"]`,
        '\tproactiveAuth = basic',
        '\temptyAuth = true',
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
