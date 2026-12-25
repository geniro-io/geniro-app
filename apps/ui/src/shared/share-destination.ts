/** The limits of one share destination: main's schema refuses by them, the Add a place form explains them. */
export const SHARE_NAME_MAX = 80;
export const MAX_SHARE_DESTINATIONS = 20;
export const SHARE_BUCKET = /^[a-z0-9][a-z0-9._-]{1,220}[a-z0-9]$/;
export const SHARE_PREFIX_MAX = 200;
export const SHARE_PREFIX = /^[A-Za-z0-9._-]+(\/[A-Za-z0-9._-]+)*$/;
export const SHARE_PROFILE = /^[A-Za-z0-9._-]{1,64}$/;
export const SHARE_COMMAND_LINES_MAX = 40;
export const SHARE_COMMAND_LINE_MAX = 500;
export const SHARE_PATTERNS_MAX = 20;
export const SHARE_PATTERN_MAX = 200;
export const SHARE_REGION = /^[a-z0-9-]{1,32}$/;

/** Characters only a shell gives meaning to — refused in a share command's argv. */
const SHELL_METACHARACTERS = /[|;&$`<>\\\n\r*?(){}[\]!~#'"]/;
const SHELL_PROGRAMS = new Set([
  'sh',
  'bash',
  'zsh',
  'dash',
  'ksh',
  'fish',
  'csh',
  'tcsh',
  'env',
]);

export function hasShellCharacters(token: string): boolean {
  return SHELL_METACHARACTERS.test(
    token.split('{file}').join('').split('{object}').join(''),
  );
}

export function startsShell(argv: readonly string[]): boolean {
  return SHELL_PROGRAMS.has(argv[0]?.split('/').pop() ?? '');
}
