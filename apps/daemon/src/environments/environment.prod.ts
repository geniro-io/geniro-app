import { homedir } from 'node:os';
import { join } from 'node:path';

import { getEnv, type LogLevel } from '@packages/common';

import { DAEMON_VERSION } from '../utils/daemon-version';
import {
  DAEMON_HOST,
  DAEMON_PIDFILE_NAME,
  DAEMON_PREFERRED_PORT,
  parseDurationMs,
  parsePort,
} from '../utils/handshake';

/**
 * Base (production) environment, laid out like the sibling api's
 * (`geniro/apps/api/src/environments`): one object literal per env, prod as the
 * base, and the SHAPE INFERRED from it — there is no hand-written interface to
 * keep in step with the object, and a field added below is typed everywhere it
 * is read without a second edit.
 *
 * Four fields deliberately do NOT go through `getEnv`, and each says why at
 * its own line: that helper boolean-coerces `'0'`/`'1'`/`'on'`/`'off'`, which
 * is wrong for a path, a port and a duration alike. Their strict parsers live
 * in `utils/handshake.ts` beside the rest of the UI→daemon contract, so this
 * file holds environments and nothing else.
 */
export const environment = () => {
  // Read once: three fields below are derived from it.
  //
  // NOT `getEnv`: a userData path of "0" or "on" would come back as a boolean.
  // The Electron UI passes its own userData path; standalone/dev runs fall back
  // to `~/.geniro`.
  const userDataDir =
    process.env.GENIRO_USER_DATA?.trim() || join(homedir(), '.geniro');

  return {
    env: getEnv('NODE_ENV', 'production'),
    appName: 'geniro-daemon',
    version: DAEMON_VERSION,

    // server
    //
    // `host` is a CONSTANT, not an env knob, and that is the one place this
    // file deliberately parts from the sibling's env-everything shape: "the
    // daemon binds 127.0.0.1 only, never a routable address" is a hard v1
    // constraint, and an env var is exactly how it would come to be broken.
    host: DAEMON_HOST,
    // NOT `getEnv`: a port must be a bindable integer, so `'4e4'`, `'0x1234'`
    // and `'99999999'` are rejected rather than silently coerced into some
    // other port. A malformed value falls back to the default.
    preferredPort: parsePort(process.env.GENIRO_PORT) ?? DAEMON_PREFERRED_PORT,

    // storage (all under the userData dir the UI hands us)
    userDataDir,
    dbPath: join(userDataDir, 'geniro.db'),
    pidfilePath: join(userDataDir, DAEMON_PIDFILE_NAME),
    // NOT `getEnv`: a path. The file a server keeps its agents' tokens in, as
    // `apps/ui/src/server/config.ts` found it; null on a Mac, which has none.
    serverEnvFile: process.env.GENIRO_SERVER_ENV_FILE?.trim() || null,

    // lifecycle
    //
    // How long the daemon may sit with no connected client and no in-flight
    // turn before exiting itself; null = never, which is the DEFAULT. Only the
    // Electron supervisor sets it, because only it can promise a UI is the
    // sole client — `pnpm daemon:dev` and the throwaway `pnpm generate:api`
    // daemon have no client by design and must stay up regardless.
    idleExitMs: parseDurationMs(process.env.GENIRO_IDLE_EXIT_MS),
    // NOT `getEnv`: a duration, set by hand on a dev or acceptance stand only;
    // absent keeps the account-spend poll's own floor (`PolledSpendService`).
    spendPollFloorMs: parseDurationMs(process.env.GENIRO_SPEND_POLL_FLOOR_MS),

    // pricing
    //
    // Whether the daemon reads the public model price catalog (models.dev) to
    // price turns a CLI does not price itself — see `ModelPriceCatalog`. A
    // switch and not a URL: the host is a constant, and the only reason to
    // turn it off is the test environment, where nothing may reach the network.
    fetchModelPrices: true,

    // stands
    //
    // Set by `scripts/stand/boot.mjs` on a throwaway profile; a packaged app
    // never passes it on. Nothing starts by itself there: no run continues
    // after a stop, the board's autopilot starts no card, no schedule comes
    // due, and monitors a previous daemon left are not restored.
    standMode: getEnv('GENIRO_STAND', false),
    // JSON of the fake issue trackers a stand reads instead of Linear and Jira;
    // read only in stand mode (`issue-trackers.ts`).
    standTrackers: process.env.GENIRO_STAND_TRACKERS ?? null,

    // NOT `getEnv`: a path. The folder a stand's fakes of `gh`, a browser and
    // OpenAI are in; without one a stand reaches none of the three.
    standVendors: process.env.GENIRO_STAND_VENDORS?.trim() || null,

    // machines
    //
    // This daemon belongs to a Geniro without a window: it takes the sign-ins
    // its owner's Mac gives, and a Mac never does (`v1/machine-setup`).
    windowless: getEnv('GENIRO_WINDOWLESS', false),

    // slack
    //
    // A stand may talk to a stand-in for Slack on this Mac, never to any other
    // address: whatever answers here is handed the user's tokens.
    slackApiUrl:
      (getEnv('GENIRO_STAND', false) &&
        /^http:\/\/127\.0\.0\.1:\d+\/[\w/-]*$/.exec(
          process.env.GENIRO_SLACK_API_URL ?? '',
        )?.[0]) ||
      'https://slack.com/api',
    // A program of the stand's in place of Slack's own command-line tool,
    // which would be downloaded and would talk to the real Slack.
    slackCliProgram:
      (getEnv('GENIRO_STAND', false) &&
        /^\/.+/.exec(process.env.GENIRO_SLACK_CLI ?? '')?.[0]) ||
      null,

    // api docs
    //
    // The OpenAPI document costs a boot seconds of CPU. Off only for specs that
    // boot a daemon and read no document.
    apiDocs: getEnv('GENIRO_API_DOCS', true),

    // logging
    logLevel: getEnv('LOG_LEVEL', 'info') as LogLevel,
    prettyLog: getEnv('PRETTY_LOGS', false),
  } as const satisfies Record<string, string | number | boolean | null>;
};
