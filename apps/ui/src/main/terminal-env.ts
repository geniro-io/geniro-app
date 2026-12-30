/**
 * Environment prefixes a user's shell must not inherit from this process:
 * `GENIRO_` is the daemon's own config, `ELECTRON_` would turn any Electron app
 * launched from the terminal into a bare Node (`ELECTRON_RUN_AS_NODE`), and
 * `npm_` is `pnpm dev`'s script context leaking into the user's `npm`.
 */
const STRIPPED_ENV_PREFIXES = ['GENIRO_', 'ELECTRON_', 'npm_'] as const;

/** What a terminal of the user's is started with. */
export function terminalEnv(source: NodeJS.ProcessEnv): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(source)) {
    if (
      value !== undefined &&
      !STRIPPED_ENV_PREFIXES.some((prefix) => key.startsWith(prefix))
    ) {
      env[key] = value;
    }
  }
  env.TERM = 'xterm-256color';
  env.COLORTERM = 'truecolor';
  env.TERM_PROGRAM = 'Geniro';
  // A Finder launch carries no locale, and zsh then mangles every non-ASCII
  // character typed at the prompt.
  if (!env.LANG) {
    env.LANG = 'en_US.UTF-8';
  }
  return env;
}
