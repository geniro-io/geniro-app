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

/** The company app's key for the person who signed in: it makes, changes and installs apps in their name. */
export const SlackCompanyKeySchema = z.object({
  access: z.string(),
  refresh: z.string().nullable(),
  /** In milliseconds since the epoch; null for one that does not run out. */
  expiresAt: z.number().nullable(),
});
export type SlackCompanyKey = z.infer<typeof SlackCompanyKeySchema>;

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
  })
  .meta({ id: 'SlackSetup' });
export type SlackSetup = z.infer<typeof SlackSetupSchema>;

export const SlackCompanyControlSchema = z
  .enum(['given', 'held', 'stuck', 'returning'])
  .meta({ id: 'SlackCompanyControl' });
export type SlackCompanyControl = z.infer<typeof SlackCompanyControlSchema>;

export const SlackCompanyTaskSchema = z
  .object({
    purpose: z
      .enum(['join', 'delete', 'release'])
      .meta({ id: 'SlackCompanyPurpose' }),
    phase: z
      .enum(['allow', 'working', 'approval', 'control', 'failed'])
      .meta({ id: 'SlackCompanyPhase' })
      .describe(
        '`allow` waits for the press in the browser, `approval` for an admin of the workspace, `control` for Slack to confirm that the company app let go of the bot, which is not connected before that',
      ),
    botId: z.string().nullable(),
    clientId: z.string(),
    name: z.string(),
    authorizeUrl: z
      .string()
      .nullable()
      .describe('Slack’s page with Allow, while it is waited for'),
    step: z
      .number()
      .int()
      .nullable()
      .describe(
        'Of a join, what is done, held or refused now: 0 the bot made, 1 installed, 2 control handed over, 3 permissions given back, 4 tokens kept; null before Slack was allowed',
      ),
    undone: z
      .array(z.number().int())
      .describe('Steps that were passed and that Geniro still tries again'),
    problem: z.string().nullable(),
    installUrl: z
      .string()
      .nullable()
      .describe(
        'Slack’s page to install the bot by hand, once an admin approved it',
      ),
  })
  .meta({ id: 'SlackCompanyTask' });
export type SlackCompanyTask = z.infer<typeof SlackCompanyTaskSchema>;

export const SlackCompanySchema = z
  .object({
    createAppUrl: z.string(),
    clientId: z
      .string()
      .nullable()
      .describe('The company app the user set up for their colleagues'),
    suggestedName: z.string(),
    bot: z
      .object({
        id: z.string(),
        clientId: z.string(),
        name: z.string(),
        control: SlackCompanyControlSchema.describe(
          'Whether the company app gave the bot up: `given`, `held` while Geniro tries again by itself, `stuck` once only a new sign-in helps, `returning` when it gave it up and Slack has not taken the permissions back',
        ),
      })
      .nullable()
      .describe('The connected bot, where a company app made it'),
    left: z
      .array(
        z
          .object({
            id: z.string(),
            clientId: z.string(),
            name: z.string(),
            control: SlackCompanyControlSchema,
            accessEnded: z
              .boolean()
              .describe('Slack ended its tokens, so it may be gone already'),
          })
          .meta({ id: 'SlackLeftBot' }),
      )
      .describe('Bots that stand in Slack and that Geniro uses no more'),
    owed: z
      .array(
        z
          .object({
            id: z.string(),
            name: z.string(),
            unconfirmed: z
              .boolean()
              .describe(
                'Geniro tries no more, and Slack never said that they ended',
              ),
          })
          .meta({ id: 'SlackOwedPermissions' }),
      )
      .describe(
        'Permissions given for a bot that Slack did not take back, beside those `bot.control` tells of',
      ),
    task: SlackCompanyTaskSchema.nullable(),
    waiting: SlackCompanyTaskSchema.nullable().describe(
      'The bot that waits for an admin while `task` is about another one',
    ),
  })
  .meta({ id: 'SlackCompany' });
export type SlackCompanyView = z.infer<typeof SlackCompanySchema>;

export const SlackStatusSchema = z.object({
  state: SlackStateSchema.describe(
    '`offline` is tried again by itself, `failed` waits for the user',
  ),
  problem: z.string().nullable(),
  accessEnded: z
    .boolean()
    .describe('It failed because Slack itself ended the tokens'),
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
  company: SlackCompanySchema,
});
export type SlackStatus = z.infer<typeof SlackStatusSchema>;
export type SlackConnectionStatus = Omit<SlackStatus, 'setup' | 'company'>;

export const SlackChannelSchema = z
  .object({ id: z.string(), name: z.string(), isPrivate: z.boolean() })
  .meta({ id: 'SlackChannel' });
export type SlackChannel = z.infer<typeof SlackChannelSchema>;
