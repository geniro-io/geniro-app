import { z } from 'zod';

export const SLACK_KEYCHAIN_SERVICE = 'geniro.slack';
export const SLACK_COMMAND_RUNNER = Symbol('SLACK_COMMAND_RUNNER');
export const SLACK_API_URL = Symbol('SLACK_API_URL');

/** Both of the user's own Slack app: one opens the connection, the other speaks as the bot. */
export interface SlackTokens {
  appToken: string;
  botToken: string;
}

export const SlackStateSchema = z
  .enum(['none', 'connecting', 'connected', 'offline', 'failed'])
  .meta({ id: 'SlackState' });
export type SlackState = z.infer<typeof SlackStateSchema>;

export const SlackStatusSchema = z.object({
  state: SlackStateSchema.describe(
    '`offline` is tried again by itself, `failed` waits for the user',
  ),
  problem: z.string().nullable(),
  /** Several Macs on one app share its messages out between them. */
  sharedWithAnother: z.boolean(),
  workspace: z.object({ id: z.string(), name: z.string() }).nullable(),
  botName: z.string().nullable(),
  owner: z.object({ userId: z.string(), boundAt: z.string() }).nullable(),
  code: z
    .object({ value: z.string(), expiresAt: z.string() })
    .nullable()
    .describe('Sent to the bot, it makes its sender the owner'),
  createAppUrl: z.string(),
});
export type SlackStatus = z.infer<typeof SlackStatusSchema>;

export const SlackChannelSchema = z
  .object({ id: z.string(), name: z.string(), isPrivate: z.boolean() })
  .meta({ id: 'SlackChannel' });
export type SlackChannel = z.infer<typeof SlackChannelSchema>;
