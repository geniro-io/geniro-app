import { IDLE_CLI_LOGIN } from './cli-login';

/** What the Settings step of onboarding reads before the daemon answered. */
export const ONBOARDING_REPLIES = {
  apis: null,
  client: null,
  capabilities: null,
  capabilitiesLoading: false,
  cliDetections: null,
  login: IDLE_CLI_LOGIN,
};
