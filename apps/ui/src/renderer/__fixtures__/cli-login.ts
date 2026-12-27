import type { CliLoginController } from '../use-cli-login';

/** A sign-in with nothing under way. */
export const IDLE_CLI_LOGIN = {
  login: null,
  starting: null,
  error: null,
  errorTarget: null,
  start: () => Promise.resolve(),
} as unknown as CliLoginController;
