import { z } from 'zod';

export const SLACK_KEYCHAIN_SERVICE = 'geniro.slack';
export const SLACK_COMMAND_RUNNER = Symbol('SLACK_COMMAND_RUNNER');
export const SLACK_API_URL = Symbol('SLACK_API_URL');
export const SLACK_CLI_SOURCE = Symbol('SLACK_CLI_SOURCE');
export const SLACK_CLI_FOLDER = Symbol('SLACK_CLI_FOLDER');

const SlackTokensSchema = z.object({
  appToken: z.string(),
  botToken: z.string(),
});
/** Both of the user's own Slack app: one opens the connection, the other speaks as the bot. */
export type SlackTokens = z.infer<typeof SlackTokensSchema>;

/** The workspace and the bot a pair of tokens belongs to. */
const SlackAppSchema = z.object({
  teamId: z.string(),
  teamName: z.string(),
  botUserId: z.string(),
  botName: z.string(),
});
export type SlackApp = z.infer<typeof SlackAppSchema>;

/** What the Keychain keeps: whose the tokens are stands beside them, so the two are never of different apps. */
export const SlackCredentialsSchema = SlackTokensSchema.extend({
  app: SlackAppSchema,
});
export type SlackCredentials = z.infer<typeof SlackCredentialsSchema>;

export const SlackStateSchema = z
  .enum(['none', 'connecting', 'connected', 'offline', 'failed'])
  .meta({ id: 'SlackState' });
export type SlackState = z.infer<typeof SlackStateSchema>;

export const SlackSetupPhaseSchema = z
  .enum([
    'installing',
    'command',
    'finishing',
    'approval',
    'failed',
    'unrevoked',
  ])
  .meta({ id: 'SlackSetupPhase' });
export type SlackSetupPhase = z.infer<typeof SlackSetupPhaseSchema>;

export const SlackSetupSchema = z
  .object({
    phase: SlackSetupPhaseSchema.describe(
      '`command` waits for the code Slack shows, `approval` for an admin of the workspace; `unrevoked` holds everything back until Slack says that its tool is signed out',
    ),
    command: z
      .string()
      .nullable()
      .describe('What the user sends in Slack to sign its tool in'),
    created: z.boolean().describe('The app is made in Slack'),
    problem: z.string().nullable(),
    appUrl: z
      .string()
      .nullable()
      .describe('The page of an app that was made and is not connected'),
    signInEndsAt: z
      .string()
      .nullable()
      .describe('When the sign-in Slack did not take back runs out by itself'),
  })
  .meta({ id: 'SlackSetup' });
export type SlackSetup = z.infer<typeof SlackSetupSchema>;

export const SlackStatusSchema = z.object({
  state: SlackStateSchema.describe(
    '`offline` is tried again by itself, `failed` waits for the user',
  ),
  problem: z.string().nullable(),
  /** Several Macs on one app share its messages out between them. */
  sharedWithAnother: z.boolean(),
  workspace: z.object({ id: z.string(), name: z.string() }).nullable(),
  botName: z.string().nullable(),
  botUserId: z.string().nullable(),
  owner: z.object({ userId: z.string(), boundAt: z.string() }).nullable(),
  code: z
    .object({ value: z.string(), expiresAt: z.string() })
    .nullable()
    .describe('Sent to the bot, it makes its sender the owner'),
  createAppUrl: z.string(),
  setup: SlackSetupSchema.nullable().describe(
    'The setup through Slack’s own command-line tool, while there is one',
  ),
});
export type SlackStatus = z.infer<typeof SlackStatusSchema>;
export type SlackConnectionStatus = Omit<SlackStatus, 'setup'>;

export const SlackChannelSchema = z
  .object({ id: z.string(), name: z.string(), isPrivate: z.boolean() })
  .meta({ id: 'SlackChannel' });
export type SlackChannel = z.infer<typeof SlackChannelSchema>;
