import { setTimeout } from 'node:timers/promises';

import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import { BadRequestException, ConflictException } from '@packages/common';

import { ProfileIdentityService } from '../../agents/services/profile-identity.service';
import { KeyedChain } from '../../agents/utils/keyed-chain';
import { TriggerChatsService } from '../../triggers/services/trigger-chats.service';
import { TriggerEventBus } from '../../triggers/services/trigger-events.bus';
import { TriggerPorts } from '../../triggers/services/trigger-ports.registry';
import { TriggerSendersService } from '../../triggers/services/trigger-senders.service';
import type { TriggerSender } from '../../triggers/triggers.types';
import { SlackCompanyDao } from '../dao/slack-company.dao';
import { SlackConnectionDao } from '../dao/slack-connection.dao';
import type { SlackCompanyBot } from '../entity/slack-company-bot.entity';
import { SlackConnection } from '../entity/slack-connection.entity';
import type {
  SlackApp,
  SlackChannel,
  SlackConnectionStatus,
  SlackCredentials,
  SlackState,
  SlackTokens,
} from '../slack.types';
import {
  appIdOf,
  CREATE_SLACK_APP_URL,
  SCOPE_WORDS,
  SLACK_BOT_SCOPES,
} from '../utils/slack-app';
import {
  buttonPressOf,
  isForAnotherBot,
  messageOf,
  stopOf,
} from '../utils/slack-envelope';
import { SlackPort } from './slack.port';
import { SlackApiClient, SlackApiError, TOKEN_GONE } from './slack-api.client';
import { SlackCliService } from './slack-cli.service';
import { registerTokens, SlackSecretsService } from './slack-secrets.service';
import { SlackSocket } from './slack-socket';

const SOURCE = 'slack';
/** A connection of ours that was just cut may still count for a moment. */
const COUNT_AGAIN_MS = 1_500;
/** How long after a start that failed the next is made, the last for every one after; a Keychain that did not answer refuses for the first minute. */
const RESUME_AGAIN_MS = [65_000, 2 * 60_000, 5 * 60_000, 15 * 60_000];

interface Live {
  row: SlackConnection;
  appToken: string;
  port: SlackPort;
  socket: SlackSocket;
}

/**
 * The user's own Slack app: its tokens, the connection it opens, and its owner.
 * Nothing is opened before the user pastes the tokens, and a connection of a
 * database copied from another profile is never opened here.
 */
@Injectable()
export class SlackConnectionService
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(SlackConnectionService.name);
  /** Saving, disconnecting and the launch, one at a time. */
  private readonly changes = new KeyedChain();
  private live: Live | null = null;
  private state: SlackState = 'none';
  private problem: string | null = null;
  private accessEnded = false;
  /** Why Slack took no message lately, while the connection itself stands. */
  private unsent: string | null = null;
  private sharedWithAnother = false;
  private destroyed = false;
  private resuming: NodeJS.Timeout | undefined;

  constructor(
    private readonly dao: SlackConnectionDao,
    private readonly companies: SlackCompanyDao,
    private readonly secrets: SlackSecretsService,
    private readonly api: SlackApiClient,
    private readonly cli: SlackCliService,
    private readonly profiles: ProfileIdentityService,
    private readonly senders: TriggerSendersService,
    private readonly chats: TriggerChatsService,
    private readonly ports: TriggerPorts,
    private readonly events: TriggerEventBus,
  ) {}

  onApplicationBootstrap(): void {
    this.resumeUntilDone(0);
  }

  /** The tokens may be there and only out of reach, as in a Keychain that is busy or locked at login. */
  private resumeUntilDone(failures: number): void {
    void this.changes
      .run(SOURCE, () => this.resume())
      .catch((error: unknown) => {
        if (this.destroyed) {
          return;
        }
        this.tell('offline', wordsOf(error));
        this.resuming = globalThis
          .setTimeout(
            () => this.resumeUntilDone(failures + 1),
            RESUME_AGAIN_MS[Math.min(failures, RESUME_AGAIN_MS.length - 1)],
          )
          .unref();
      });
  }

  /** What kept the connection from being opened is over: try again now. */
  reopen(): void {
    if (this.live === null) {
      clearTimeout(this.resuming);
      this.resumeUntilDone(0);
    }
  }

  onModuleDestroy(): void {
    this.destroyed = true;
    clearTimeout(this.resuming);
    this.live?.socket.stop();
  }

  async status(): Promise<SlackConnectionStatus> {
    const row = await this.own();
    const owner = row === null ? null : await this.senders.ownerOf(SOURCE);
    const code = this.senders.codeOf(SOURCE);
    return {
      state: row === null ? 'none' : this.state,
      problem: row === null ? null : (this.problem ?? this.unsent),
      accessEnded: row !== null && this.accessEnded,
      sharedWithAnother: this.sharedWithAnother,
      workspace: row === null ? null : { id: row.teamId, name: row.teamName },
      botName: row?.botName ?? null,
      botUserId: row?.botUserId ?? null,
      owner:
        owner === null
          ? null
          : { userId: owner.userId, boundAt: owner.boundAt.toISOString() },
      code:
        code === null
          ? null
          : { value: code.value, expiresAt: code.expiresAt.toISOString() },
      createAppUrl: CREATE_SLACK_APP_URL,
    };
  }

  /** How it stands once whatever changes it now is through. */
  settled(): Promise<SlackConnectionStatus> {
    return this.changes.run(SOURCE, () => this.status());
  }

  /**
   * Check both tokens with Slack, keep them and connect; for the same workspace
   * everything set up stays. `signedIn` is the person Slack itself named at a
   * sign-in on this Mac: nobody else set the app up, so they own it without a code.
   * Every way to connect ends here, and none does while Slack's own tool is signed
   * in; its sign-in begins only between two changes ({@link whileNoneStands}).
   * `admit` is asked right before the first thing is kept, with the bot connected
   * then, and throws where these tokens may not take its place.
   */
  async connect(
    pasted: SlackTokens,
    signedIn: TriggerSender | null = null,
    admit?: (standingBot: string | null) => void,
  ): Promise<SlackConnectionStatus> {
    const tokens = {
      appToken: pasted.appToken.trim(),
      botToken: pasted.botToken.trim(),
    };
    checkShape(tokens);
    registerTokens(tokens);
    await this.changes.run(SOURCE, async () => {
      this.refuseWhileToolSignedIn();
      await this.refuseControlled(tokens);
      const app = await this.checked(tokens);
      const credentials = { ...tokens, app };
      const standing = await this.own();
      if (standing === null) {
        await this.refuseShared(tokens.appToken);
        await this.refuseControlled(tokens, app);
        admit?.(null);
        await this.connectFirst(credentials);
      } else if (standing.teamId !== app.teamId) {
        throw new ConflictException(
          'SLACK_OTHER_WORKSPACE',
          `These tokens are for ${app.teamName}; disconnect ${standing.teamName} first`,
        );
      } else {
        const another = standing.botUserId !== app.botUserId;
        if (another) {
          await this.refuseShared(tokens.appToken);
        }
        await this.refuseControlled(tokens, app);
        admit?.(standing.botUserId);
        await this.secrets.write(standing.id, credentials);
        try {
          await this.adopt(standing, credentials, another);
        } catch (error) {
          this.close();
          this.tell('failed', 'Slack was not connected to the end, try again');
          throw error;
        }
      }
      if (signedIn?.workspaceId === app.teamId) {
        await this.chats.appointOwner(SOURCE, signedIn);
      }
      if ((await this.senders.ownerOf(SOURCE)) === null) {
        this.senders.issueCode(SOURCE);
      }
    });
    return this.status();
  }

  /**
   * Begin something no connection may be made beside, between two changes and only
   * while nothing is connected: a change asked for later finds it begun. Null where
   * something is connected.
   */
  whileNoneStands<T>(
    begin: () => Promise<T>,
  ): Promise<{ begun: Promise<T> } | null> {
    return this.changes.run(SOURCE, async () =>
      (await this.own()) === null ? { begun: begin() } : null,
    );
  }

  refuseWhileToolSignedIn(): void {
    if (this.cli.holdsSignIn()) {
      throw new ConflictException(
        'SLACK_TOOL_SIGNED_IN',
        'Slack’s tool may still be signed in, so no app can be connected yet. Finish that under Make a new app, or come back in 15 minutes at most',
      );
    }
  }

  /**
   * Write down that a company's app may control this bot, between two changes: a
   * connection of it asked for later is refused, and nothing is written while one
   * is open.
   */
  async noteControl(
    bot: Pick<SlackCompanyBot, 'appId' | 'botUserId'>,
    write: () => Promise<void>,
  ): Promise<void> {
    await this.changes.run(SOURCE, async () => {
      const { live } = this;
      if (
        live !== null &&
        this.state !== 'failed' &&
        isBot(bot, live.appToken, live.row.botUserId)
      ) {
        throw new ConflictException(
          'SLACK_BOT_CONNECTED',
          'This bot is connected. Disconnect Slack first',
        );
      }
      await write();
    });
  }

  /** Whoever runs a company's app could read what is said to a bot it controls, so such a bot is never connected. */
  private async refuseControlled(
    { appToken }: SlackTokens,
    app?: SlackApp,
  ): Promise<void> {
    const bots = await this.companies.botsOf(await this.profiles.ownId());
    if (
      bots.some((bot) => bot.controlled && isBot(bot, appToken, app?.botUserId))
    ) {
      throw new ConflictException(
        'SLACK_STILL_CONTROLLED',
        'Your company’s app still controls this bot, so it cannot be connected yet',
      );
    }
  }

  private async connectFirst(credentials: SlackCredentials): Promise<void> {
    // Rows of a database copied here belong to another profile's app.
    await this.chats.forgetSource(SOURCE);
    const row = Object.assign(new SlackConnection(), credentials.app, {
      profileId: await this.profiles.ownId(),
    });
    await this.dao.save(row);
    try {
      await this.secrets.write(row.id, credentials);
    } catch (error) {
      await this.dao.remove(row.id);
      throw error;
    }
    this.open(row, credentials, true);
  }

  /** Two computers on one app would share its messages out between them, so the second is refused before anything is kept. */
  private async refuseShared(appToken: string): Promise<void> {
    if ((await this.othersOn(appToken)) === 0) {
      return;
    }
    await setTimeout(COUNT_AGAIN_MS);
    if ((await this.othersOn(appToken)) > 0) {
      throw new ConflictException(
        'SLACK_CONNECTED_ELSEWHERE',
        'This app is already connected on another computer, and each message would reach only one of them. Disconnect it there first',
      );
    }
  }

  private othersOn(appToken: string): Promise<number> {
    return new Promise((resolve, reject) => {
      const socket = new SlackSocket({
        address: () => this.api.socketUrl(appToken),
        deliver: () => undefined,
        news: (news) => {
          socket.stop();
          if (news.state === 'connected') {
            resolve(news.others);
          } else {
            reject(
              new BadRequestException(
                news.state === 'failed'
                  ? 'SLACK_NOT_LISTENING'
                  : 'SLACK_UNREACHABLE',
                news.problem,
              ),
            );
          }
        },
      });
      socket.start();
    });
  }

  /**
   * Connect as the app the Keychain names. The row follows it, also after a
   * stop between the two: what was said to another bot is forgotten first.
   */
  private async adopt(
    row: SlackConnection,
    credentials: SlackCredentials,
    counted = false,
  ): Promise<void> {
    const { app } = credentials;
    if (row.teamId !== app.teamId || row.botUserId !== app.botUserId) {
      this.close();
      await this.chats.forgetConversations(SOURCE);
    }
    const adopted = Object.assign(new SlackConnection(), row, app);
    await this.dao.save(adopted);
    this.open(adopted, credentials, counted);
  }

  /** Forget the tokens, the owner and every place that starts work; the chats stay. */
  async disconnect(): Promise<void> {
    await this.changes.run(SOURCE, async () => {
      const row = await this.own();
      if (row === null) {
        return;
      }
      this.close();
      try {
        await this.secrets.delete(row.id);
        await this.chats.forgetSource(SOURCE);
        await this.dao.remove(row.id);
      } catch (error) {
        this.tell('failed', 'Slack was not disconnected to the end, try again');
        throw error;
      }
      this.tell('none', null);
    });
  }

  async issueCode(): Promise<SlackConnectionStatus> {
    await this.changes.run(SOURCE, async () => {
      if ((await this.own()) === null) {
        throw notConnected();
      }
      this.senders.issueCode(SOURCE);
    });
    return this.status();
  }

  async channels(): Promise<SlackChannel[]> {
    const row = await this.own();
    const tokens = row === null ? null : await this.secrets.read(row.id);
    if (tokens === null) {
      throw notConnected();
    }
    try {
      return await this.api.channels(tokens.botToken);
    } catch (error) {
      throw new BadRequestException('SLACK_CHANNELS_FAILED', wordsOf(error));
    }
  }

  private async resume(): Promise<void> {
    const row = await this.own();
    if (row === null || this.live !== null) {
      return;
    }
    if (this.cli.holdsSignIn()) {
      throw new Error(
        'Slack’s own tool may still be signed in. The bot connects once Slack ends that, in about 15 minutes at most',
      );
    }
    const credentials = await this.secrets.read(row.id);
    if (credentials === null) {
      this.tell('failed', 'the Slack tokens are no longer in the Keychain');
      return;
    }
    await this.refuseControlled(credentials, credentials.app);
    await this.adopt(row, credentials);
  }

  private open(
    row: SlackConnection,
    tokens: SlackTokens,
    /** Another connection was cut a moment ago and may still be counted. */
    counted = false,
  ): void {
    let own = counted ? 1 : 0;
    this.close();
    if (this.destroyed) {
      return;
    }
    const port = new SlackPort(
      this.api,
      row.teamId,
      row.botUserId,
      tokens.botToken,
      (refusal) => {
        if (this.live?.port === port) {
          this.noteDelivery(refusal);
        }
      },
    );
    const socket = new SlackSocket({
      address: () => this.api.socketUrl(tokens.appToken),
      deliver: (type, payload, taken) => {
        if (this.live?.socket !== socket) {
          return;
        }
        void this.deliver(row, type, payload, taken).catch((error: unknown) => {
          this.logger.warn(`a Slack event was not taken: ${wordsOf(error)}`);
        });
      },
      news: (news) => {
        if (this.live?.socket !== socket) {
          return;
        }
        if (news.state === 'connected') {
          this.sharedWithAnother = news.others > own;
          own = 0;
          this.tell('connected', null);
          this.ports.cameBack(SOURCE);
          return;
        }
        if (news.state === 'failed') {
          this.ports.close(SOURCE);
        }
        this.tell(
          news.state,
          news.problem,
          news.code !== null && TOKEN_GONE.has(news.code),
        );
      },
    });
    this.live = { row, appToken: tokens.appToken, port, socket };
    this.ports.open(port);
    this.tell('connecting', null);
    socket.start();
  }

  private close(): void {
    clearTimeout(this.resuming);
    this.live?.socket.stop();
    this.live?.port.close();
    this.live = null;
    this.sharedWithAnother = false;
    this.unsent = null;
    this.ports.close(SOURCE);
  }

  /** The socket lives by the app token and the messages by the bot token, so one can work without the other. */
  private noteDelivery(refusal: SlackApiError | null): void {
    if (refusal !== null && TOKEN_GONE.has(refusal.code)) {
      this.close();
      this.tell('failed', refusal.message, true);
      return;
    }
    const unsent = refusal?.message ?? null;
    if (this.unsent !== unsent) {
      this.unsent = unsent;
      this.events.publish();
    }
  }

  private async deliver(
    row: SlackConnection,
    type: string,
    payload: unknown,
    taken: () => void,
  ): Promise<void> {
    if (type !== 'events_api') {
      const press = type === 'interactive' ? buttonPressOf(payload) : null;
      if (press !== null) {
        await this.chats.press(press);
      }
      // Slack never sends a press again: one never told to have arrived shows its sender a warning there.
      taken();
      return;
    }
    if (isForAnotherBot(payload, row.botUserId)) {
      this.close();
      this.tell('failed', 'the two tokens belong to different Slack apps');
      return;
    }
    const message = messageOf(payload, row.botUserId);
    const stop = stopOf(payload);
    if (message !== null) {
      await this.chats.receive(message);
    } else if (stop !== null) {
      await this.chats.stop(stop);
    }
    taken();
  }

  private async checked(tokens: SlackTokens): Promise<SlackApp> {
    const { scopes, ...app } = await this.asked('The bot token (xoxb-)', () =>
      this.api.identity(tokens.botToken),
    );
    const missing = SLACK_BOT_SCOPES.filter(
      (scope) => scopes?.includes(scope) === false,
    );
    if (missing.length > 0) {
      throw new BadRequestException(
        'SLACK_SCOPES_MISSING',
        `The app may not ${listed(
          missing.map((scope) => SCOPE_WORDS[scope]),
          'or',
        )}. Add ${listed(missing, 'and')} in Slack, then install it again`,
      );
    }
    await this.asked('The app token (xapp-)', () =>
      this.api.socketUrl(tokens.appToken),
    );
    return app;
  }

  private async asked<T>(what: string, ask: () => Promise<T>): Promise<T> {
    try {
      return await ask();
    } catch (error) {
      if (!(error instanceof SlackApiError)) {
        throw error;
      }
      throw new BadRequestException(
        error.passing ? 'SLACK_UNREACHABLE' : 'SLACK_TOKEN_REFUSED',
        error.passing
          ? 'Slack did not answer, try again'
          : `${what} did not work: ${error.message}`,
      );
    }
  }

  private async own(): Promise<SlackConnection | null> {
    return this.dao.ofProfile(await this.profiles.ownId());
  }

  private tell(
    state: SlackState,
    problem: string | null,
    accessEnded = false,
  ): void {
    if (this.state !== state || this.problem !== problem) {
      this.state = state;
      this.problem = problem;
      this.accessEnded = accessEnded;
      this.events.publish();
    }
  }
}

/** Whether these tokens are the bot's; who it is may not be known on either side yet. */
function isBot(
  { appId, botUserId }: Pick<SlackCompanyBot, 'appId' | 'botUserId'>,
  appToken: string,
  tokensOf: string | undefined,
): boolean {
  return (
    appId === appIdOf(appToken) ||
    (tokensOf !== undefined && botUserId === tokensOf)
  );
}

function checkShape({ appToken, botToken }: SlackTokens): void {
  for (const [name, start, token] of [
    ['app', 'xapp-', appToken],
    ['bot', 'xoxb-', botToken],
  ] as const) {
    if (!new RegExp(`^${start}[A-Za-z0-9-]{10,300}$`).test(token)) {
      throw new BadRequestException(
        'SLACK_TOKEN_SHAPE',
        `The ${name} token starts with ${start}. Check which token is in which field.`,
      );
    }
  }
}

function listed(words: readonly string[], joint: 'and' | 'or'): string {
  return words.length < 2
    ? words.join('')
    : `${words.slice(0, -1).join(', ')} ${joint} ${words.at(-1)}`;
}

function notConnected(): ConflictException {
  return new ConflictException('SLACK_NOT_CONNECTED', 'Slack is not connected');
}

function wordsOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
