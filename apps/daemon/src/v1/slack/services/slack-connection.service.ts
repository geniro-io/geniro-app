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
import type { InboundMessage } from '../../triggers/triggers.types';
import { SlackConnectionDao } from '../dao/slack-connection.dao';
import { SlackConnection } from '../entity/slack-connection.entity';
import type {
  SlackChannel,
  SlackState,
  SlackStatus,
  SlackTokens,
} from '../slack.types';
import { CREATE_SLACK_APP_URL, SLACK_BOT_SCOPES } from '../utils/slack-app';
import {
  buttonPressOf,
  isForAnotherBot,
  messageOf,
} from '../utils/slack-envelope';
import { SlackPort } from './slack.port';
import {
  SlackApiClient,
  SlackApiError,
  type SlackIdentity,
  TOKEN_GONE,
} from './slack-api.client';
import { registerTokens, SlackSecretsService } from './slack-secrets.service';
import { SlackSocket } from './slack-socket';

const SOURCE = 'slack';

interface Live {
  row: SlackConnection;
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
  /** Why Slack took no message lately, while the connection itself stands. */
  private unsent: string | null = null;
  private sharedWithAnother = false;
  private destroyed = false;

  constructor(
    private readonly dao: SlackConnectionDao,
    private readonly secrets: SlackSecretsService,
    private readonly api: SlackApiClient,
    private readonly profiles: ProfileIdentityService,
    private readonly senders: TriggerSendersService,
    private readonly chats: TriggerChatsService,
    private readonly ports: TriggerPorts,
    private readonly events: TriggerEventBus,
  ) {}

  onApplicationBootstrap(): void {
    void this.changes
      .run(SOURCE, () => this.resume())
      .catch((error: unknown) => {
        this.tell('failed', wordsOf(error));
      });
  }

  onModuleDestroy(): void {
    this.destroyed = true;
    this.live?.socket.stop();
  }

  async status(): Promise<SlackStatus> {
    const row = await this.own();
    const owner = row === null ? null : await this.senders.ownerOf(SOURCE);
    const code = this.senders.codeOf(SOURCE);
    return {
      state: row === null ? 'none' : this.state,
      problem: row === null ? null : (this.problem ?? this.unsent),
      sharedWithAnother: this.sharedWithAnother,
      workspace: row === null ? null : { id: row.teamId, name: row.teamName },
      botName: row?.botName ?? null,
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

  /** Check both tokens with Slack, keep them and connect; for the same workspace everything set up stays. */
  async connect(pasted: SlackTokens): Promise<SlackStatus> {
    const tokens = {
      appToken: pasted.appToken.trim(),
      botToken: pasted.botToken.trim(),
    };
    checkShape(tokens);
    registerTokens(tokens);
    await this.changes.run(SOURCE, async () => {
      const identity = await this.checked(tokens);
      const standing = await this.own();
      if (standing !== null && standing.teamId !== identity.teamId) {
        throw new ConflictException(
          'SLACK_OTHER_WORKSPACE',
          `These tokens are for ${identity.teamName}; disconnect ${standing.teamName} first`,
        );
      }
      if (standing === null) {
        // Rows of a database copied here belong to another profile's app.
        await this.chats.forgetSource(SOURCE);
      }
      const row = Object.assign(new SlackConnection(), standing, {
        profileId: await this.profiles.ownId(),
        teamId: identity.teamId,
        teamName: identity.teamName,
        botUserId: identity.botUserId,
        botName: identity.botName,
      });
      await this.dao.save(row);
      try {
        await this.secrets.write(row.id, tokens);
      } catch (error) {
        await (standing === null
          ? this.dao.remove(row.id)
          : this.dao.save(standing));
        throw error;
      }
      if (standing !== null && standing.botUserId !== identity.botUserId) {
        await this.chats.forgetConversations(SOURCE);
      }
      this.open(row, tokens);
      if ((await this.senders.ownerOf(SOURCE)) === null) {
        this.senders.issueCode(SOURCE);
      }
    });
    return this.status();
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

  async issueCode(): Promise<SlackStatus> {
    if ((await this.own()) === null) {
      throw notConnected();
    }
    this.senders.issueCode(SOURCE);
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
    if (row === null) {
      return;
    }
    const tokens = await this.secrets.read(row.id);
    if (tokens === null) {
      this.tell('failed', 'the Slack tokens are no longer in the Keychain');
      return;
    }
    this.open(row, tokens);
  }

  private open(row: SlackConnection, tokens: SlackTokens): void {
    this.close();
    if (this.destroyed) {
      return;
    }
    const port = new SlackPort(this.api, tokens.botToken, (refusal) => {
      if (this.live?.port === port) {
        this.noteDelivery(refusal);
      }
    });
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
          this.sharedWithAnother = news.others > 0;
          this.tell('connected', null);
          this.ports.cameBack(SOURCE);
          return;
        }
        if (news.state === 'failed') {
          this.ports.close(SOURCE);
        }
        this.tell(news.state, news.problem);
      },
    });
    this.live = { row, port, socket };
    this.ports.open(port);
    this.tell('connecting', null);
    socket.start();
  }

  private close(): void {
    this.live?.socket.stop();
    this.live = null;
    this.sharedWithAnother = false;
    this.unsent = null;
    this.ports.close(SOURCE);
  }

  /** The socket lives by the app token and the messages by the bot token, so one can work without the other. */
  private noteDelivery(refusal: SlackApiError | null): void {
    if (refusal !== null && TOKEN_GONE.has(refusal.code)) {
      this.close();
      this.tell('failed', refusal.message);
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
    if (message !== null && !(await this.claimed(row, message))) {
      await this.chats.receive(message);
    }
    taken();
  }

  /** Whether the message was the code that makes its sender the owner. */
  private async claimed(
    row: SlackConnection,
    message: InboundMessage,
  ): Promise<boolean> {
    const owner = await this.senders.ownerOf(SOURCE);
    if (owner?.claimedBy === message.externalId) {
      return true;
    }
    if (
      !message.direct ||
      message.sender.workspaceId !== row.teamId ||
      !(await this.senders.claim(SOURCE, message.sender, message, () =>
        this.chats.forgetConversations(SOURCE),
      ))
    ) {
      return false;
    }
    void this.live?.port
      .post(message, {
        kind: 'note',
        text: 'This is your Geniro now. Only you can start agents and answer them from here.',
      })
      .catch((error: unknown) => {
        this.logger.warn(`the owner was not greeted: ${wordsOf(error)}`);
      });
    return true;
  }

  private async checked(tokens: SlackTokens): Promise<SlackIdentity> {
    const identity = await this.asked('The bot token (xoxb-)', () =>
      this.api.identity(tokens.botToken),
    );
    const missing = SLACK_BOT_SCOPES.filter(
      (scope) => identity.scopes?.includes(scope) === false,
    );
    if (missing.length > 0) {
      throw new BadRequestException(
        'SLACK_SCOPES_MISSING',
        `The Slack app lacks ${missing.join(', ')}: create it from the link above, or add them and reinstall it`,
      );
    }
    await this.asked('The app token (xapp-)', () =>
      this.api.socketUrl(tokens.appToken),
    );
    return identity;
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

  private tell(state: SlackState, problem: string | null): void {
    if (this.state !== state || this.problem !== problem) {
      this.state = state;
      this.problem = problem;
      this.events.publish();
    }
  }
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

function notConnected(): ConflictException {
  return new ConflictException('SLACK_NOT_CONNECTED', 'Slack is not connected');
}

function wordsOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
