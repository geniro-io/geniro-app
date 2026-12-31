import { createHash, randomBytes } from 'node:crypto';
import { userInfo } from 'node:os';
import { setTimeout as sleep } from 'node:timers/promises';

import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@packages/common';

import { RUNTIME_TOKEN, type RuntimeInfo } from '../../../auth/runtime';
import { safeEqual } from '../../../auth/safe-equal';
import { ProfileIdentityService } from '../../agents/services/profile-identity.service';
import { KeyedChain } from '../../agents/utils/keyed-chain';
import { registerSecret } from '../../diagnostics/utils/redact';
import { TriggerEventBus } from '../../triggers/services/trigger-events.bus';
import { SlackCompanyDao } from '../dao/slack-company.dao';
import { SlackCompanyBot } from '../entity/slack-company-bot.entity';
import type {
  SlackCompanyControl,
  SlackCompanyKey,
  SlackCompanyTask,
  SlackCompanyView,
  SlackConnectionStatus,
  SlackTokens,
} from '../slack.types';
import { slackAppManifestNamed } from '../utils/slack-app';
import {
  CREATE_COMPANY_APP_URL,
  SLACK_APP_NAME_LENGTH,
  SLACK_CLIENT_ID,
  SLACK_COMPANY_SCOPES,
  slackSignInReturn,
  suggestedBotName,
} from '../utils/slack-company-app';
import { APP_REFUSALS } from '../utils/slack-refusals';
import {
  SlackApiClient,
  SlackApiError,
  type SlackSignIn,
  TOKEN_GONE,
} from './slack-api.client';
import { SlackConnectionService } from './slack-connection.service';
import { SlackSecretsService } from './slack-secrets.service';
import { SlackSetupService } from './slack-setup.service';

const WORK = 'company';
const INSTALL_STEP = 1;
const RELEASE_STEP = 2;
const SIGN_IN_MS = 10 * 60_000;
/** A key this close to its end is renewed before it is used. */
const RENEW_BEFORE_MS = 60_000;
/** The longest a company app's key is kept, whatever it waits for. */
const KEEP_KEY_MS = 30 * 24 * 60 * 60_000;
/** How long after one try to let go of what is held the next is made, the last for every one after. */
const TEND_AGAIN_MS = [60_000, 2 * 60_000, 5 * 60_000, 15 * 60_000];
/** How often a bot that waits for an admin is looked at for its age alone. */
const LOOK_AGAIN_MS = 6 * 60 * 60_000;
/** How long a bot whose install Slack did not answer waits for the next press before it is deleted. */
const UNFINISHED_MS = 15 * 60_000;
/** Slack lets an app change hands about once a minute. */
const PATIENCE_MS = 90_000;

const NOT_TAKEN_BACK = 'Slack did not take your permissions back yet';
const NO_COMPANY_APPS =
  'This Slack does not let a company app make bots. Make a new app of your own instead';

const NOT_FOUND =
  'Slack does not find this bot, which may mean that somebody deleted it there';

/** Words for whatever was asked for. */
const ANY_WORDS: Readonly<Record<string, string>> = {
  ratelimited: 'Slack asked to wait a minute',
  app_not_found: NOT_FOUND,
  invalid_app_id: NOT_FOUND,
};

const WORDS: Readonly<Record<string, string>> = {
  ...APP_REFUSALS,
  service_limits_exceeded:
    'This workspace already has 10 apps, the most Slack’s free plan allows. Ask your Slack admin to remove one',
  feature_not_available: NO_COMPANY_APPS,
  manager_app_not_eligible: NO_COMPANY_APPS,
  invalid_manager_app: NO_COMPANY_APPS,
  invalid_manifest: 'Slack did not take this name. Choose another one',
  app_approval_request_eligible:
    'An admin of this Slack has to approve the bot, and Slack did not send them the request',
};

/** What to say of any refusal of these, whose words would otherwise be about making a bot. */
const REFUSED: Readonly<Record<string, string>> = {
  'apps.manifest.delete':
    'Slack refused to delete the bot. Try again, or ask a Slack admin to remove it',
  'apps.connectManager':
    'Slack refused to let Geniro change the bot. Try again, or ask a Slack admin',
  'apps.disconnectManager': 'Slack refused to end that',
};

const REQUEST_PENDING = 'app_approval_request_pending';
/** An admin approved the bot, and Slack leaves the install to the user. */
const INSTALL_BY_HAND = 'admin_approval_required';
/** What proves that a token is over; `invalid_auth` does not, Slack says it of a refused address too. */
const TOKEN_OVER: ReadonlySet<string> = new Set([
  'token_revoked',
  'token_expired',
  'account_inactive',
]);
const REFRESH_OVER: ReadonlySet<string> = new Set([
  ...TOKEN_OVER,
  'invalid_refresh_token',
]);
const NO_SUCH_APP: ReadonlySet<string> = new Set([
  'app_not_found',
  'invalid_app_id',
  'invalid_app',
]);
/** Refusals after which Slack may have done a part of what was asked, or was never heard. */
function mayBeDone(error: SlackApiError): boolean {
  return (
    (error.passing && !NOTHING_DONE.has(error.code)) ||
    error.code === 'unknown_error'
  );
}
const NOTHING_DONE: ReadonlySet<string> = new Set([
  'ratelimited',
  'rate_limited',
]);
/** Slack's own word that the company app controls the bot no more. `app_not_found` is none: Slack says it of an app that is only out of reach too. */
const NOT_CONTROLLED: ReadonlySet<string> = new Set([
  'app_not_managed',
  'app_not_owned_by_manager_app',
]);

interface Attempt {
  purpose: SlackCompanyTask['purpose'];
  phase: 'allow' | 'working' | 'failed';
  clientId: string;
  name: string;
  /** Null until it is made. */
  bot: SlackCompanyBot | null;
  /** Slack installed it in this attempt. */
  installed: boolean;
  step: number | null;
  problem: string | null;
  /** Disconnect takes back what the attempt was for. */
  stop: AbortController;
  signIn: {
    state: string;
    verifier: string;
    redirectUri: string;
    url: string;
    timer: NodeJS.Timeout;
  } | null;
}

/** What came of giving a key back: `later` is worth another try, `unknown` is no word either way. */
type KeyEnd = 'over' | 'later' | 'unknown';

/** What a finished sign-in tells the page in the browser. */
export interface SlackSignInReturn {
  ok: boolean;
  message: string;
}

/**
 * A bot of the user's own, made through an app one person of their company set
 * up. The user signs in on Slack's page, Geniro makes and installs the bot with
 * the key it is given, has the company app let go of it, and gives the key back.
 * A key is kept past that only while something of its waits, 30 days at most.
 */
@Injectable()
export class SlackCompanyService
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(SlackCompanyService.name);
  /** Whatever changes a bot or its key, one after the other. */
  private readonly works = new KeyedChain();
  private attempt: Attempt | null = null;
  /** What came of asking for the bot that waits; null until it is asked for again. */
  private waitNews: string | null = null;
  /** The tokens of the bot that waits for its release, for this run of Geniro alone: Slack gives them again with another install. */
  private unused: { botId: string; tokens: SlackTokens } | null = null;
  private tending: NodeJS.Timeout | undefined;
  private tendAt = Infinity;
  private tries = 0;
  private destroyed = false;

  constructor(
    private readonly dao: SlackCompanyDao,
    private readonly secrets: SlackSecretsService,
    private readonly api: SlackApiClient,
    private readonly connection: SlackConnectionService,
    private readonly setup: SlackSetupService,
    private readonly profiles: ProfileIdentityService,
    private readonly events: TriggerEventBus,
    @Inject(RUNTIME_TOKEN) private readonly runtime: RuntimeInfo,
  ) {}

  onApplicationBootstrap(): void {
    this.tendIn(0);
  }

  onModuleDestroy(): void {
    this.destroyed = true;
    clearTimeout(this.tending);
    clearTimeout(this.attempt?.signIn?.timer);
  }

  async view(status: SlackConnectionStatus): Promise<SlackCompanyView> {
    const bots = await this.bots();
    const { attempt } = this;
    const own = connectedOf(bots, status);
    const waiting = bots.find((bot) => bot.asked || isHeldBack(bot));
    const waits = waiting === undefined ? null : this.waitingTask(waiting);
    return {
      createAppUrl: CREATE_COMPANY_APP_URL,
      clientId: await this.dao.clientIdOf(await this.profiles.ownId()),
      suggestedName: suggestedBotName(userInfo().username),
      bot:
        own === undefined
          ? null
          : {
              id: own.id,
              clientId: own.clientId,
              name: own.name,
              control: controlOf(own),
            },
      left: bots
        .filter(
          (bot) =>
            bot.appId !== null &&
            bot !== own &&
            bot !== waiting &&
            !(
              attempt?.purpose === 'join' &&
              attempt.phase === 'working' &&
              attempt.bot?.id === bot.id
            ),
        )
        .map((bot) => ({
          id: bot.id,
          clientId: bot.clientId,
          name: labelOf(bot),
          control: controlOf(bot),
          accessEnded: bot.accessEnded,
        })),
      owed: bots
        .filter(
          (bot) =>
            bot.keyUnconfirmed ||
            (bot !== own &&
              bot.keySince !== null &&
              !bot.asked &&
              !bot.controlled &&
              attempt?.bot?.id !== bot.id),
        )
        .map((bot) => ({
          id: bot.id,
          name: labelOf(bot),
          unconfirmed: bot.keyUnconfirmed,
        })),
      task:
        attempt === null
          ? waits
          : {
              purpose: attempt.purpose,
              phase: attempt.phase,
              botId: attempt.bot?.id ?? null,
              clientId: attempt.clientId,
              name: attempt.name,
              authorizeUrl: attempt.signIn?.url ?? null,
              step: attempt.step,
              undone: undoneOf(attempt.bot),
              problem: attempt.problem,
              installUrl: null,
            },
      waiting: attempt === null || attempt.purpose === 'join' ? null : waits,
    };
  }

  private waitingTask(bot: SlackCompanyBot): SlackCompanyTask {
    const heldBack = isHeldBack(bot);
    return {
      purpose: 'join',
      phase: heldBack ? 'control' : 'approval',
      botId: bot.id,
      clientId: bot.clientId,
      name: bot.name,
      authorizeUrl: null,
      step: heldBack ? RELEASE_STEP : INSTALL_STEP,
      undone: [],
      problem: !heldBack
        ? this.waitNews
        : bot.keySince === null
          ? 'The permissions you gave ended before that. Press Try now, then Allow in Slack'
          : `${this.waitNews ?? 'Slack did not confirm it yet'}. Geniro tries again by itself`,
      installUrl: bot.installUrl,
    };
  }

  /** Remember the company app the user made for their colleagues. */
  async setApp(clientId: string): Promise<void> {
    checkClientId(clientId);
    await this.dao.saveClientId(await this.profiles.ownId(), clientId);
    this.events.publish();
  }

  /** A bot through the company app; the one that lost its access, or was not connected to the end, is gone on with. */
  async join(clientId: string, asked: string): Promise<void> {
    checkClientId(clientId);
    const name = asked.trim();
    if (name === '' || name.length > SLACK_APP_NAME_LENGTH) {
      throw new BadRequestException(
        'SLACK_BOT_NAME',
        `A bot’s name is 1 to ${SLACK_APP_NAME_LENGTH} characters long`,
      );
    }
    this.connection.refuseWhileToolSignedIn();
    const status = await this.connection.settled();
    const bots = await this.bots();
    const own = connectedOf(bots, status);
    if (status.state !== 'none' && !(own && status.state === 'failed')) {
      throw new ConflictException(
        'SLACK_ALREADY_CONNECTED',
        'Slack is connected already',
      );
    }
    if (bots.some(({ asked: waits }) => waits)) {
      throw new ConflictException(
        'SLACK_BOT_WAITS',
        'A bot of yours waits for your Slack admin already',
      );
    }
    this.setup.cancel();
    const unfinished = bots.find(
      (bot) =>
        bot.appId !== null &&
        bot.unfinishedSince !== null &&
        bot.clientId === clientId &&
        bot.name === name,
    );
    const again =
      [own, unfinished].find((bot) => bot?.clientId === clientId) ?? null;
    await this.begin('join', again, {
      clientId,
      name: again?.name ?? name,
    });
  }

  /** Whether the admin answered; an approved bot is connected. */
  async check(): Promise<void> {
    this.connection.refuseWhileToolSignedIn();
    const bot = (await this.bots()).find(({ asked }) => asked);
    if (bot === undefined) {
      throw new ConflictException(
        'SLACK_NOTHING_WAITS',
        'No bot waits for an approval',
      );
    }
    this.setup.cancel();
    await this.begin('join', bot, bot);
  }

  /** Have the company app let go of the bot now; one that waited for that alone is connected then. */
  async release(): Promise<void> {
    const bots = await this.bots();
    const heldBack = bots.find(isHeldBack);
    if (heldBack !== undefined) {
      this.connection.refuseWhileToolSignedIn();
      this.setup.cancel();
      await this.begin('join', heldBack, heldBack);
      return;
    }
    const own = connectedOf(bots, await this.connection.status());
    if (own === undefined || controlOf(own) === 'given') {
      return;
    }
    await this.begin('release', own, own);
  }

  /** Delete a bot Geniro uses no more from Slack. */
  async deleteLeft(id: string): Promise<void> {
    const bots = await this.bots();
    const bot = bots.find((one) => one.id === id);
    if (bot === undefined) {
      throw botGone();
    }
    if (bot === connectedOf(bots, await this.connection.status())) {
      throw new ConflictException(
        'SLACK_BOT_CONNECTED',
        'This bot is connected. Disconnect Slack first',
      );
    }
    await this.begin('delete', bot, bot);
  }

  /** Another way to connect begins: not while a bot is being made, and a page still open in the browser makes none after it. */
  giveWay(): void {
    if (this.attempt?.phase === 'working') {
      throw new ConflictException(
        'SLACK_COMPANY_WORKS',
        'Slack is still making your bot',
      );
    }
    if (this.attempt?.phase === 'allow') {
      this.end(this.attempt);
    }
  }

  /** Slack was connected another way: a bot that waits for an admin is not wanted any more. */
  connectedOtherwise(): void {
    if (this.attempt?.phase !== 'working' && this.attempt !== null) {
      this.end(this.attempt);
    }
    this.tendIn(0);
  }

  /** Give up what waits for the browser or for an admin, by the bot it is about. What is being done in Slack already is done to the end. */
  async cancel(botId: string | null): Promise<void> {
    const { attempt } = this;
    if (attempt !== null && (attempt.bot?.id ?? null) === botId) {
      if (attempt.phase !== 'working') {
        this.end(attempt);
      }
      return;
    }
    await this.works.run(WORK, async () => {
      const bot = (await this.bots()).find(
        ({ asked, id }) => asked && id === botId,
      );
      if (bot !== undefined) {
        giveUp(bot);
        await this.dao.saveBot(bot);
        try {
          await this.letGo(bot);
        } catch (error) {
          this.tendIn(TEND_AGAIN_MS[0]!);
          throw error;
        } finally {
          this.events.publish();
        }
      }
    });
  }

  /** The user saw to permissions Slack never said it had taken back. */
  async seenTo(botId: string): Promise<void> {
    await this.works.run(WORK, async () => {
      const bot = (await this.bots()).find(({ id }) => id === botId);
      if (bot !== undefined) {
        bot.keyUnconfirmed = false;
        await this.store(bot);
      }
    });
    this.events.publish();
  }

  /** Forget the connection at once. What is still to be undone in Slack goes on by itself. */
  async disconnect(): Promise<void> {
    const { attempt } = this;
    if (attempt !== null) {
      attempt.stop.abort();
      this.end(attempt);
    }
    const status = await this.connection.status();
    await this.connection.disconnect();
    this.events.publish();
    void this.works
      .run(WORK, async () => {
        const own = connectedOf(await this.bots(), status);
        if (own !== undefined) {
          const installedAgain =
            isHeldBack(own) ||
            (attempt?.bot?.id === own.id && attempt.installed);
          giveUp(own);
          own.accessEnded =
            status.accessEnded &&
            own.botUserId === status.botUserId &&
            !installedAgain;
          await this.store(own);
        }
      })
      .catch((error: unknown) => {
        this.logger.warn(
          `a Slack company bot was not let go of: ${wordsOf(error)}`,
        );
      })
      .then(() => {
        this.events.publish();
        this.tendIn(0);
      });
  }

  /** Slack sent the browser back. The `state` is spent on first sight, so a repeated or a foreign one is refused. */
  async complete(query: {
    state?: string;
    code?: string;
    error?: string;
  }): Promise<SlackSignInReturn> {
    const { attempt } = this;
    const { state, code, error } = query;
    const signIn = attempt?.signIn ?? null;
    if (
      attempt?.phase !== 'allow' ||
      signIn === null ||
      state === undefined ||
      !safeEqual(state, signIn.state)
    ) {
      return {
        ok: false,
        message:
          'This sign-in has run out or was used already. Start it again in Geniro.',
      };
    }
    clearTimeout(signIn.timer);
    attempt.signIn = null;
    const refused = (problem: string): SlackSignInReturn => {
      this.fail(attempt, problem);
      return {
        ok: false,
        message: 'The sign-in was not finished. Go back to Geniro.',
      };
    };
    if (code === undefined) {
      const nothing =
        attempt.purpose === 'join' ? 'Nothing was made' : 'Nothing was changed';
      return refused(
        error === 'access_denied'
          ? `You pressed Cancel in Slack. ${nothing}`
          : `Slack did not finish the sign-in. ${nothing}`,
      );
    }
    registerSecret(code, 'Slack sign-in code');
    this.tell(attempt, { phase: 'working', problem: null });
    let person: SlackSignIn;
    try {
      person = await this.api.signIn({
        clientId: attempt.clientId,
        code,
        verifier: signIn.verifier,
        redirectUri: signIn.redirectUri,
      });
    } catch (failure) {
      return refused(wordsOf(failure));
    }
    const { bot } = attempt;
    const gaveUp = attempt.stop.signal.aborted;
    if (
      gaveUp ||
      (bot !== null &&
        (bot.teamId !== person.teamId || bot.userId !== person.userId))
    ) {
      await this.works
        .run(WORK, async () => {
          const keeper = await this.keeperOf(attempt, person);
          await this.settle(keeper, person.key);
        })
        .catch((failure: unknown) => {
          this.logger.warn(
            `a key of a Slack company app was not given back: ${wordsOf(failure)}`,
          );
          this.tendIn(TEND_AGAIN_MS[0]!);
        });
      return refused(
        gaveUp
          ? 'You disconnected Slack'
          : 'You signed in to Slack as somebody else. Sign in as the person this bot belongs to',
      );
    }
    this.work(attempt, person.key, person);
    return { ok: true, message: 'Done. You can close this tab.' };
  }

  private async begin(
    purpose: Attempt['purpose'],
    bot: SlackCompanyBot | null,
    { clientId, name }: { clientId: string; name: string },
  ): Promise<void> {
    if (this.attempt?.phase === 'working') {
      throw new ConflictException(
        'SLACK_COMPANY_WORKS',
        'Slack is still at the last thing you asked for',
      );
    }
    if (this.attempt !== null) {
      this.end(this.attempt);
    }
    const attempt = newAttempt(purpose, bot, { clientId, name });
    this.attempt = attempt;
    let held: SlackCompanyKey | null;
    try {
      held =
        bot === null
          ? null
          : await this.works.run(WORK, async () => {
              const now = async (): Promise<SlackCompanyBot | null> =>
                (await this.bots()).find(({ id }) => id === bot.id) ?? null;
              attempt.bot = await now();
              if (
                attempt.bot !== null &&
                purpose === 'join' &&
                keptTooLong(attempt.bot)
              ) {
                await this.letGo(attempt.bot);
                attempt.bot = await now();
              }
              if (attempt.bot?.awaitsRelease && purpose === 'delete') {
                giveUp(attempt.bot);
                await this.dao.saveBot(attempt.bot);
              }
              if (attempt.bot === null) {
                return null;
              }
              return purpose === 'release' && onlyGivesBack(attempt.bot)
                ? this.keptKey(attempt.bot)
                : this.heldKey(attempt.bot);
            });
      if (attempt.bot === null && purpose !== 'join') {
        throw botGone();
      }
    } catch (error) {
      this.end(attempt);
      throw error;
    }
    if (held !== null) {
      this.work(attempt, held, null);
      return;
    }
    if (
      purpose === 'release' &&
      attempt.bot !== null &&
      onlyGivesBack(attempt.bot)
    ) {
      this.end(attempt);
      return;
    }
    const verifier = randomBytes(32).toString('base64url');
    const state = randomBytes(32).toString('base64url');
    const redirectUri = slackSignInReturn(this.runtime.port);
    registerSecret(verifier, 'Slack sign-in verifier');
    this.tell(attempt, {
      phase: 'allow',
      signIn: {
        state,
        verifier,
        redirectUri,
        url: this.api.authorizeUrl({
          client_id: clientId,
          user_scope: SLACK_COMPANY_SCOPES.join(','),
          state,
          code_challenge: createHash('sha256')
            .update(verifier)
            .digest('base64url'),
          code_challenge_method: 'S256',
          redirect_uri: redirectUri,
        }),
        timer: setTimeout(
          () => this.fail(attempt, 'The sign-in ran out. Open Slack again'),
          SIGN_IN_MS,
        ).unref(),
      },
    });
  }

  /** Do what the attempt is for, and give the key back or keep it for what still waits. */
  private work(
    attempt: Attempt,
    key: SlackCompanyKey,
    person: SlackSignIn | null,
  ): void {
    this.tell(attempt, { phase: 'working' });
    void this.through(
      attempt,
      this.works.run(WORK, () => this.carryOut(attempt, key, person)),
    );
  }

  /** End the attempt by what comes of its work. */
  private async through(attempt: Attempt, work: Promise<void>): Promise<void> {
    try {
      await work;
      this.end(attempt);
    } catch (error) {
      if (!(error instanceof SlackApiError)) {
        this.logger.warn(`a Slack company bot failed: ${wordsOf(error)}`);
      }
      this.fail(attempt, wordsOf(error));
    }
  }

  private async carryOut(
    attempt: Attempt,
    key: SlackCompanyKey,
    person: SlackSignIn | null,
  ): Promise<void> {
    try {
      if (person !== null) {
        attempt.bot ??= await this.keeperOf(attempt, person);
        await this.hold(attempt.bot, key);
      }
      if (attempt.purpose === 'join') {
        await this.bring(attempt, attempt.bot!, key);
      } else if (attempt.purpose === 'delete') {
        await this.remove(attempt.bot!, key);
      } else {
        await this.free(attempt.bot!, key);
        this.connection.reopen();
        if (!(await this.settle(attempt.bot!, key))) {
          throw new Error(NOT_TAKEN_BACK);
        }
      }
    } catch (error) {
      if (
        isKeyGone(error) &&
        attempt.bot !== null &&
        attempt.bot.keySince !== null
      ) {
        const end = await this.giveBack(key);
        if (end !== 'later') {
          await this.doneWithKey(attempt.bot, end);
        }
      }
      throw error;
    } finally {
      if (attempt.bot !== null) {
        await this.settle(attempt.bot, key);
      }
    }
  }

  private async bring(
    attempt: Attempt,
    bot: SlackCompanyBot,
    key: SlackCompanyKey,
  ): Promise<void> {
    const { signal } = attempt.stop;
    this.connection.refuseWhileToolSignedIn();
    this.admit(bot, (await this.connection.settled()).botUserId);
    signal.throwIfAborted();
    const heldBack = isHeldBack(bot);
    this.tell(attempt, { step: heldBack ? RELEASE_STEP : 0 });
    bot.unfinishedSince = new Date();
    await this.dao.saveBot(bot);
    if (
      !heldBack &&
      bot.appId !== null &&
      bot.installed &&
      !(await this.regain(bot, key, signal))
    ) {
      const standing = await this.connection.status();
      Object.assign(bot, {
        appId: null,
        replaces: connectedOf([bot], standing) ? standing.botUserId : null,
        installed: false,
        botUserId: null,
        botName: null,
      });
    }
    signal.throwIfAborted();
    if (bot.appId === null) {
      bot.appId = await this.api.createApp(
        key.access,
        slackAppManifestNamed(bot.name),
      );
      bot.controlled = true;
      await this.dao.saveBot(bot);
    }
    signal.throwIfAborted();
    let tokens =
      heldBack && this.unused?.botId === bot.id ? this.unused.tokens : null;
    if (tokens === null) {
      if (!heldBack) {
        this.tell(attempt, { step: INSTALL_STEP });
      }
      tokens = await this.install(bot, bot.appId, key);
      if (tokens === null) {
        return;
      }
      this.unused = { botId: bot.id, tokens };
    }
    attempt.installed = true;
    Object.assign(bot, {
      installed: true,
      asked: false,
      installUrl: null,
      accessEnded: false,
      awaitsRelease: true,
    });
    await this.dao.saveBot(bot);
    this.tell(attempt, { step: RELEASE_STEP });
    await this.free(bot, key);
    this.unused = null;
    this.tell(attempt, { step: 3 });
    // Before the bot's tokens are used, so that using them shows they outlive the key.
    await this.settle(bot, key);
    this.tell(attempt, { step: 4 });
    try {
      const { botUserId, botName } = await this.api.identity(tokens.botToken);
      Object.assign(bot, { botUserId, botName });
      await this.dao.saveBot(bot);
      await this.connection.connect(
        tokens,
        { workspaceId: bot.teamId, userId: bot.userId },
        (standing) => {
          signal.throwIfAborted();
          this.admit(bot, standing);
        },
      );
    } catch (error) {
      throw new Error(
        `The bot is made, but not connected: ${signal.aborted ? 'you disconnected Slack' : wordsOf(error)}`,
        { cause: error },
      );
    }
    bot.unfinishedSince = null;
    await this.dao.saveBot(bot);
  }

  /** Throws where the bot would take the place of somebody else's. */
  private admit(bot: SlackCompanyBot, standing: string | null): void {
    if (standing !== null && !isNamed(bot, standing)) {
      throw new Error('Slack was connected in another way meanwhile');
    }
  }

  /** A row for the key of a sign-in before anything is made with it, so that it can be given back whatever happens. */
  private async keeperOf(
    { clientId, name }: Attempt,
    { teamId, userId, key }: SlackSignIn,
  ): Promise<SlackCompanyBot> {
    const keeper = Object.assign(new SlackCompanyBot(), {
      profileId: await this.profiles.ownId(),
      clientId,
      name,
      teamId,
      userId,
    });
    await this.hold(keeper, key);
    return keeper;
  }

  /** Null where an admin has to approve it first. One that is refused does not stay behind half-made. */
  private async install(
    bot: SlackCompanyBot,
    appId: string,
    key: SlackCompanyKey,
  ): Promise<SlackTokens | null> {
    try {
      return await this.api.installApp(key.access, appId);
    } catch (error) {
      if (
        !(error instanceof SlackApiError) ||
        error.passing ||
        isKeyGone(error)
      ) {
        throw error;
      }
      if (error.code === REQUEST_PENDING || error.code === INSTALL_BY_HAND) {
        await this.waitForAdmin(bot, error);
        return null;
      }
      Object.assign(bot, { asked: false, installUrl: null });
      if (!bot.installed) {
        bot.unfinishedSince = null;
      }
      await this.dao.saveBot(bot);
      if (!bot.installed) {
        await this.remove(bot, key).catch((failure: unknown) => {
          this.logger.warn(
            `a Slack bot that was not installed stays: ${wordsOf(failure)}`,
          );
        });
      }
      throw error;
    }
  }

  private async waitForAdmin(
    bot: SlackCompanyBot,
    { code, page }: SlackApiError,
  ): Promise<void> {
    const approved = code === INSTALL_BY_HAND;
    this.waitNews =
      approved && page === null
        ? 'Your Slack admin approved the bot, but Slack gives no page to install it. Press Cancel and make a new app of your own'
        : !approved && bot.asked
          ? 'Your Slack admin has not approved it yet'
          : null;
    bot.asked = true;
    bot.installUrl = approved ? page : null;
    await this.dao.saveBot(bot);
  }

  /**
   * Put the bot under the company app again; false when Slack knows no such app
   * any more. That it may be controlled is written down before Slack is asked, so
   * neither a stop nor a lost answer leaves a controlled bot that reads as free.
   */
  private async regain(
    bot: SlackCompanyBot,
    key: SlackCompanyKey,
    signal?: AbortSignal,
  ): Promise<boolean> {
    const before = bot.controlled;
    await this.connection.noteControl(bot, () => {
      bot.controlled = true;
      return this.dao.saveBot(bot);
    });
    try {
      await patiently(
        () => this.api.takeControl(key.access, bot.appId!),
        signal,
      );
      return true;
    } catch (error) {
      const known = error instanceof SlackApiError ? error : null;
      if (known?.code === 'app_already_managed') {
        return true;
      }
      if (known === null || !mayBeDone(known)) {
        bot.controlled = before;
        await this.dao.saveBot(bot);
      }
      if (known !== null && NO_SUCH_APP.has(known.code) && !before) {
        return false;
      }
      throw error;
    }
  }

  private async free(
    bot: SlackCompanyBot,
    key: SlackCompanyKey,
  ): Promise<void> {
    if (!bot.controlled || bot.appId === null) {
      return;
    }
    try {
      await this.api.giveControl(key.access, bot.appId);
    } catch (error) {
      if (
        !(error instanceof SlackApiError) ||
        !NOT_CONTROLLED.has(error.code)
      ) {
        throw error;
      }
    }
    Object.assign(bot, { controlled: false, awaitsRelease: false });
    await this.dao.saveBot(bot);
  }

  /** The row stays until the key is given back. */
  private async remove(
    bot: SlackCompanyBot,
    key: SlackCompanyKey,
  ): Promise<void> {
    if (
      bot.appId !== null &&
      (bot.controlled || (await this.regain(bot, key))) &&
      !(await this.deleted(bot.appId, key))
    ) {
      bot.controlled = false;
      if (
        (await this.regain(bot, key)) &&
        !(await this.deleted(bot.appId, key))
      ) {
        throw new Error('Slack did not let the bot be deleted');
      }
    }
    giveUp(bot);
    Object.assign(bot, { appId: null, controlled: false, installed: false });
    await this.dao.saveBot(bot);
  }

  /** Whether the app is gone; false where the company app does not control it after all. */
  private async deleted(appId: string, key: SlackCompanyKey): Promise<boolean> {
    try {
      await patiently(() => this.api.deleteApp(key.access, appId));
    } catch (error) {
      if (error instanceof SlackApiError && NOT_CONTROLLED.has(error.code)) {
        return false;
      }
      if (!(error instanceof SlackApiError) || !NO_SUCH_APP.has(error.code)) {
        throw error;
      }
    }
    return true;
  }

  /** The row says that there is a key before the Keychain holds it, so none is ever forgotten there. */
  private async hold(
    bot: SlackCompanyBot,
    key: SlackCompanyKey,
  ): Promise<void> {
    try {
      bot.keySince ??= new Date();
      await this.dao.saveBot(bot);
      await this.secrets.writeKey(bot.id, key);
    } catch (error) {
      await this.giveUpKey(bot, key);
      throw error;
    }
  }

  /** A key that could not be kept: Slack is asked to end it now, and the row says so if it did not. */
  private async giveUpKey(
    bot: SlackCompanyBot,
    key: SlackCompanyKey,
  ): Promise<void> {
    await this.doneWithKey(bot, await this.giveBack(key)).catch(
      (error: unknown) => {
        this.logger.warn(
          `a key of a Slack company app is still kept: ${wordsOf(error)}`,
        );
        this.tendIn(TEND_AGAIN_MS[0]!);
      },
    );
  }

  /** The key as it is kept, good for giving it back; null once there is none. */
  private async keptKey(bot: SlackCompanyBot): Promise<SlackCompanyKey | null> {
    if (bot.keySince === null) {
      return null;
    }
    const key = bot.keyDone ? null : await this.secrets.readKey(bot.id);
    if (key === null) {
      await (bot.keyDone
        ? this.forgetKey(bot)
        : this.doneWithKey(bot, 'unknown'));
    }
    return key;
  }

  /** The key to do something with, renewed where it ran out: only for a bot something is still to be done with, since a renewed one is a new permission to be given back. */
  private async heldKey(bot: SlackCompanyBot): Promise<SlackCompanyKey | null> {
    const key = await this.keptKey(bot);
    if (key === null) {
      return null;
    }
    if (
      key.expiresAt === null ||
      key.expiresAt - RENEW_BEFORE_MS > Date.now()
    ) {
      return key;
    }
    let { refresh } = key;
    if (refresh !== null) {
      try {
        const fresh = await this.api.renewKey(bot.clientId, refresh);
        // The old one runs out by itself within RENEW_BEFORE_MS.
        await this.hold(bot, fresh);
        return fresh;
      } catch (error) {
        if (!(error instanceof SlackApiError) || error.passing) {
          throw error;
        }
        if (REFRESH_OVER.has(error.code)) {
          refresh = null;
        }
      }
    }
    const end = await this.giveBack({ ...key, refresh });
    if (end === 'later') {
      throw new Error(NOT_TAKEN_BACK);
    }
    await this.doneWithKey(bot, end);
    return null;
  }

  /** Give the key back unless something of the bot's still needs it; whether Slack took it. One it did not take is kept and given back later. */
  private async settle(
    bot: SlackCompanyBot,
    key: SlackCompanyKey,
  ): Promise<boolean> {
    if (bot.keySince === null || bot.keyDone) {
      return true;
    }
    if (bot.asked || bot.controlled) {
      this.tendIn(bot.asked ? LOOK_AGAIN_MS : this.nextTry());
      return false;
    }
    const end = await this.giveBack(key);
    if (end !== 'over') {
      this.tendIn(TEND_AGAIN_MS[0]!);
      return false;
    }
    await this.doneWithKey(bot, end);
    return true;
  }

  /** Both halves of the key: the refresh token would bring the other one back. */
  private async giveBack({
    access,
    refresh,
  }: SlackCompanyKey): Promise<KeyEnd> {
    let end: KeyEnd = 'over';
    for (const token of [access, refresh]) {
      try {
        if (token !== null) {
          await this.api.revoke(token);
        }
      } catch (error) {
        const known = error instanceof SlackApiError ? error : null;
        if (known !== null && TOKEN_OVER.has(known.code)) {
          continue;
        }
        this.logger.warn(
          `Slack did not take the company app's key back: ${wordsOf(error)}`,
        );
        if (end !== 'later') {
          end = known === null || known.passing ? 'later' : 'unknown';
        }
      }
    }
    return end;
  }

  /** Slack is asked no more about the key. Written down before the Keychain item goes, so a stop between the two asks nothing twice and claims nothing. */
  private async doneWithKey(bot: SlackCompanyBot, end: KeyEnd): Promise<void> {
    bot.keyDone = true;
    bot.keyUnconfirmed ||= end !== 'over';
    await this.dao.saveBot(bot);
    await this.forgetKey(bot);
  }

  private async forgetKey(bot: SlackCompanyBot): Promise<void> {
    if (bot.keySince !== null) {
      await this.secrets.delete(bot.id);
      Object.assign(bot, { keySince: null, keyDone: false });
    }
    await this.store(bot);
  }

  /** Keep the row while anything of it is still to be told or undone; that of the connected bot stays without an app too. */
  private async store(bot: SlackCompanyBot): Promise<void> {
    const over =
      bot.appId === null &&
      bot.keySince === null &&
      !bot.keyUnconfirmed &&
      !connectedOf([bot], await this.connection.status());
    await (over ? this.dao.removeBot(bot.id) : this.dao.saveBot(bot));
  }

  /** What a kept key waits for, one bot at a time: at the launch, after a refusal, and for its age. */
  private tendIn(ms: number): void {
    const at = Date.now() + ms;
    if (this.destroyed || this.tendAt <= at) {
      return;
    }
    clearTimeout(this.tending);
    this.tendAt = at;
    this.tending = setTimeout(() => {
      this.tendAt = Infinity;
      void this.tend();
    }, ms).unref();
  }

  private nextTry(): number {
    return TEND_AGAIN_MS[Math.min(this.tries, TEND_AGAIN_MS.length - 1)]!;
  }

  private async tend(): Promise<void> {
    let again: number | null = null;
    const soon = (): void => {
      again = this.nextTry();
    };
    await this.works
      .run(WORK, async () => {
        for (const bot of await this.bots()) {
          if (bot.keySince === null || this.destroyed) {
            continue;
          }
          if (
            this.attempt?.phase === 'working' &&
            this.attempt.bot?.id === bot.id
          ) {
            soon();
            continue;
          }
          try {
            const came = await this.letGo(bot);
            if (came === 'admin') {
              again ??= LOOK_AGAIN_MS;
            } else if (came === 'again') {
              soon();
            } else {
              this.events.publish();
            }
          } catch (error) {
            this.logger.warn(
              `a key of a Slack company app is still kept: ${wordsOf(error)}`,
            );
            soon();
          }
        }
      })
      .catch((error: unknown) => {
        this.logger.warn(`Slack company bots were not read: ${wordsOf(error)}`);
        soon();
      });
    if (again === null || again === LOOK_AGAIN_MS) {
      this.tries = 0;
    } else {
      this.tries += 1;
    }
    if (again !== null) {
      this.tendIn(again);
    }
  }

  /** End what the key of one bot is kept for, and then the key, unless an admin or the user is still waited for; `again` or an error where it has to be tried again. */
  private async letGo(
    bot: SlackCompanyBot,
  ): Promise<'admin' | 'again' | 'done'> {
    if (bot.keySince === null) {
      return 'done';
    }
    const old = keptTooLong(bot);
    const status = await this.connection.status();
    const elsewhere =
      (!bot.installed || bot.awaitsRelease) &&
      status.state !== 'none' &&
      !connectedOf([bot], status);
    if (!old && !elsewhere) {
      if (bot.asked) {
        return 'admin';
      }
      if (!bot.installed && isFresh(bot.unfinishedSince)) {
        return 'again';
      }
      if (isHeldBack(bot)) {
        return this.goOnWith(bot);
      }
    }
    giveUp(bot);
    let key: SlackCompanyKey | null;
    try {
      key = await (onlyGivesBack(bot) ? this.keptKey(bot) : this.heldKey(bot));
    } catch (error) {
      if (!old) {
        throw error;
      }
      await this.doneWithKey(bot, 'unknown');
      return 'done';
    }
    if (key === null) {
      await this.store(bot);
      return 'done';
    }
    try {
      await (bot.installed ? this.free(bot, key) : this.remove(bot, key));
    } catch (error) {
      if (!old && !isKeyGone(error)) {
        throw error;
      }
    }
    const end = await this.giveBack(key);
    if (end !== 'over' && !old) {
      throw new Error(NOT_TAKEN_BACK);
    }
    await this.doneWithKey(bot, end);
    if (connectedOf([bot], status)) {
      this.connection.reopen();
    }
    return 'done';
  }

  /** By itself, what a press on Try now does; it only waits for the user once Slack needs their Allow. */
  private async goOnWith(bot: SlackCompanyBot): Promise<'again' | 'done'> {
    if (this.attempt?.phase === 'allow' || this.attempt?.phase === 'working') {
      return 'again';
    }
    const key = await this.heldKey(bot);
    if (key === null) {
      return 'done';
    }
    const attempt = newAttempt('join', bot, bot);
    this.attempt = attempt;
    this.events.publish();
    await this.through(attempt, this.carryOut(attempt, key, null));
    return isHeldBack(bot) && bot.keySince !== null ? 'again' : 'done';
  }

  private async bots(): Promise<SlackCompanyBot[]> {
    return this.dao.botsOf(await this.profiles.ownId());
  }

  private end(attempt: Attempt): void {
    if (this.attempt === attempt) {
      clearTimeout(attempt.signIn?.timer);
      this.attempt = null;
      this.events.publish();
    }
  }

  /** A bot that waits goes on waiting, whatever came of asking for it. */
  private fail(attempt: Attempt, problem: string): void {
    if (
      this.attempt === attempt &&
      attempt.purpose === 'join' &&
      attempt.bot !== null &&
      (attempt.bot.asked || isHeldBack(attempt.bot))
    ) {
      this.waitNews = problem;
      this.end(attempt);
      return;
    }
    this.tell(attempt, { phase: 'failed', signIn: null, problem });
  }

  private tell(attempt: Attempt, news: Partial<Attempt>): void {
    if (this.attempt === attempt) {
      Object.assign(attempt, news);
      this.events.publish();
    }
  }
}

function connectedOf(
  bots: readonly SlackCompanyBot[],
  { botUserId }: SlackConnectionStatus,
): SlackCompanyBot | undefined {
  return botUserId === null
    ? undefined
    : bots.find((bot) => isNamed(bot, botUserId));
}

function isNamed(
  { botUserId, replaces }: SlackCompanyBot,
  connected: string,
): boolean {
  return botUserId === connected || replaces === connected;
}

/** Nobody waits for the bot any more. */
function giveUp(bot: SlackCompanyBot): void {
  Object.assign(bot, {
    asked: false,
    installUrl: null,
    unfinishedSince: null,
    awaitsRelease: false,
  });
}

/** Everything about the bot is done but the one thing it is not connected without. */
function isHeldBack({
  awaitsRelease,
  controlled,
  asked,
}: SlackCompanyBot): boolean {
  return awaitsRelease && controlled && !asked;
}

/** Nothing is left to be done with the bot in Slack: a key of it is only to be given back. */
function onlyGivesBack({
  appId,
  installed,
  controlled,
}: SlackCompanyBot): boolean {
  return appId === null || (installed && !controlled);
}

function newAttempt(
  purpose: Attempt['purpose'],
  bot: SlackCompanyBot | null,
  { clientId, name }: { clientId: string; name: string },
): Attempt {
  return {
    purpose,
    phase: 'working',
    clientId,
    name,
    bot,
    installed: false,
    step: null,
    problem: null,
    stop: new AbortController(),
    signIn: null,
  };
}

function keptTooLong({ keySince }: SlackCompanyBot): boolean {
  return keySince !== null && Date.now() - keySince.getTime() > KEEP_KEY_MS;
}

function isFresh(since: Date | null): boolean {
  return since !== null && Date.now() - since.getTime() < UNFINISHED_MS;
}

function botGone(): NotFoundException {
  return new NotFoundException('SLACK_BOT_GONE', 'This bot is gone already');
}

function controlOf(bot: SlackCompanyBot): SlackCompanyControl {
  if (bot.controlled) {
    return bot.keySince === null ? 'stuck' : 'held';
  }
  return bot.keySince === null ? 'given' : 'returning';
}

/** The steps of a join that were passed and are still to be done. */
function undoneOf(bot: SlackCompanyBot | null): number[] {
  return bot === null ? [] : bot.keySince === null ? [] : [3];
}

function labelOf({ botName, name }: SlackCompanyBot): string {
  return botName === null ? name : `@${botName}`;
}

function checkClientId(clientId: string): void {
  if (!SLACK_CLIENT_ID.test(clientId)) {
    throw new BadRequestException(
      'SLACK_CLIENT_ID',
      'A Client ID is two numbers with a dot between them',
    );
  }
}

/** Once more after the wait Slack asks for, where that is short. */
async function patiently<T>(
  ask: () => Promise<T>,
  signal?: AbortSignal,
): Promise<T> {
  try {
    return await ask();
  } catch (error) {
    const wait =
      error instanceof SlackApiError && error.code === 'ratelimited'
        ? (error.retryAfterMs ?? PATIENCE_MS)
        : null;
    if (wait === null || wait > PATIENCE_MS) {
      throw error;
    }
    await sleep(wait, undefined, { ref: false, signal });
    return ask();
  }
}

function isKeyGone(error: unknown): boolean {
  return error instanceof SlackApiError && TOKEN_GONE.has(error.code);
}

function wordsOf(error: unknown): string {
  if (error instanceof SlackApiError) {
    const { code, method, passing, message } = error;
    const refused =
      method === null || passing || TOKEN_GONE.has(code)
        ? undefined
        : REFUSED[method];
    return ANY_WORDS[code] ?? refused ?? WORDS[code] ?? message;
  }
  return error instanceof Error ? error.message : String(error);
}
