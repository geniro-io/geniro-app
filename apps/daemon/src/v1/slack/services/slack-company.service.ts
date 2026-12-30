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
  ratelimited: 'Slack asked to wait. Try again in a minute',
};

/** An admin has the request, or approved the bot and Slack has not let the company app install it yet. */
const WAITS_FOR_ADMIN: ReadonlySet<string> = new Set([
  'app_approval_request_pending',
  'admin_approval_required',
]);
const NO_SUCH_APP: ReadonlySet<string> = new Set([
  'app_not_found',
  'invalid_app_id',
  'invalid_app',
]);
const NOT_CONTROLLED: ReadonlySet<string> = new Set([
  ...NO_SUCH_APP,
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
  /** What came of asking for the bot that waits for an admin; null until it is asked for again. */
  private waitNews: string | null = null;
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
    const waiting = bots.find(({ asked }) => asked);
    const task = attempt ?? waiting ?? null;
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
        })),
      task:
        task === null
          ? null
          : task instanceof SlackCompanyBot
            ? {
                purpose: 'join',
                phase: 'approval',
                botId: task.id,
                clientId: task.clientId,
                name: task.name,
                authorizeUrl: null,
                step: 1,
                undone: [],
                problem: this.waitNews,
              }
            : {
                purpose: task.purpose,
                phase: task.phase,
                botId: task.bot?.id ?? null,
                clientId: task.clientId,
                name: task.name,
                authorizeUrl: task.signIn?.url ?? null,
                step: task.step,
                undone: undoneOf(task.bot),
                problem: task.problem,
              },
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
    const status = await this.connection.status();
    const bots = await this.bots();
    const own = connectedOf(bots, status);
    if (status.state !== 'none' && !(own && status.state === 'failed')) {
      throw new ConflictException(
        'SLACK_ALREADY_CONNECTED',
        'Slack is connected already',
      );
    }
    const making = this.setup.current()?.phase;
    if (making === 'finishing' || making === 'unrevoked') {
      throw new ConflictException(
        'SLACK_SETUP_RUNS',
        'Another app of yours is not finished yet. See Make a new app',
      );
    }
    if (bots.some(({ asked: waits }) => waits)) {
      throw new ConflictException(
        'SLACK_BOT_WAITS',
        'A bot of yours waits for your Slack admin already',
      );
    }
    this.setup.cancel();
    const { attempt } = this;
    const unfinished = bots.find(
      (bot) =>
        attempt?.purpose === 'join' &&
        attempt.bot?.id === bot.id &&
        bot.appId !== null &&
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
    const bot = (await this.bots()).find(({ asked }) => asked);
    if (bot === undefined) {
      throw new ConflictException(
        'SLACK_NOTHING_WAITS',
        'No bot waits for an approval',
      );
    }
    await this.begin('join', bot, bot);
  }

  /** Have the company app let go of the connected bot now. */
  async release(): Promise<void> {
    const own = connectedOf(await this.bots(), await this.connection.status());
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

  /** Give up what waits for the browser or for an admin. What is being done in Slack already is done to the end. */
  async cancel(): Promise<void> {
    if (this.attempt?.phase === 'working') {
      return;
    }
    if (this.attempt !== null) {
      this.end(this.attempt);
      return;
    }
    await this.works.run(WORK, async () => {
      const bot = (await this.bots()).find(({ asked }) => asked);
      if (bot !== undefined) {
        bot.asked = false;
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

  /** Forget the connection. A bot Slack itself took the access of is not left behind: it is gone, or an admin's to deal with. */
  async disconnect(): Promise<void> {
    const { attempt } = this;
    attempt?.stop.abort();
    if (attempt?.phase === 'allow') {
      this.end(attempt);
    }
    const status = await this.connection.status();
    await this.connection.disconnect();
    this.events.publish();
    await this.works.run(WORK, async () => {
      if (attempt !== null) {
        this.end(attempt);
      }
      const own = connectedOf(await this.bots(), status);
      if (own === undefined) {
        return;
      }
      const installedAgain =
        attempt?.purpose === 'join' &&
        attempt.bot?.id === own.id &&
        (attempt.step ?? 0) > INSTALL_STEP;
      if (
        status.accessEnded &&
        own.botUserId === status.botUserId &&
        !own.controlled &&
        !installedAgain
      ) {
        own.appId = null;
      }
      own.asked = false;
      if (own.keySince === null) {
        await this.forgetKey(own);
      } else {
        await this.dao.saveBot(own);
        this.tendIn(0);
      }
    });
    this.events.publish();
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
    if (
      bot !== null &&
      (bot.teamId !== person.teamId || bot.userId !== person.userId)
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
        'You signed in to Slack as somebody else. Sign in as the person this bot belongs to',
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
    const attempt: Attempt = {
      purpose,
      phase: 'working',
      clientId,
      name,
      bot,
      step: null,
      problem: null,
      stop: new AbortController(),
      signIn: null,
    };
    this.attempt = attempt;
    let held: SlackCompanyKey | null;
    try {
      held =
        bot === null
          ? null
          : await this.works.run(WORK, async () => {
              attempt.bot =
                (await this.bots()).find(({ id }) => id === bot.id) ?? null;
              return attempt.bot === null ? null : this.heldKey(attempt.bot);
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
    void this.works
      .run(WORK, async () => {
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
            if (!(await this.settle(attempt.bot!, key))) {
              throw new Error(NOT_TAKEN_BACK);
            }
          }
        } catch (error) {
          if (
            isKeyGone(error) &&
            attempt.bot !== null &&
            (await this.giveBack(key))
          ) {
            await this.forgetKey(attempt.bot);
          }
          throw error;
        } finally {
          if (attempt.bot !== null) {
            await this.settle(attempt.bot, key);
          }
        }
      })
      .then(() => this.end(attempt))
      .catch((error: unknown) => {
        if (!(error instanceof SlackApiError)) {
          this.logger.warn(`a Slack company bot failed: ${wordsOf(error)}`);
        }
        this.fail(attempt, wordsOf(error));
      });
  }

  private async bring(
    attempt: Attempt,
    bot: SlackCompanyBot,
    key: SlackCompanyKey,
  ): Promise<void> {
    const { signal } = attempt.stop;
    this.tell(attempt, { step: 0 });
    if (
      bot.appId !== null &&
      bot.botUserId !== null &&
      !(await this.regain(bot, key, signal))
    ) {
      const standing = await this.connection.status();
      Object.assign(bot, {
        appId: null,
        replaces: connectedOf([bot], standing) ? standing.botUserId : null,
        botUserId: null,
        botName: null,
      });
    }
    if (bot.appId === null) {
      bot.appId = await this.api.createApp(
        key.access,
        slackAppManifestNamed(bot.name),
      );
      bot.controlled = true;
      await this.dao.saveBot(bot);
    }
    this.tell(attempt, { step: INSTALL_STEP });
    const tokens = await this.install(bot, bot.appId, key);
    if (tokens === null) {
      this.waitNews = bot.asked
        ? 'Your Slack admin has not approved it yet'
        : null;
      bot.asked = true;
      await this.dao.saveBot(bot);
      return;
    }
    bot.asked = false;
    this.tell(attempt, { step: 2 });
    await this.free(bot, key).catch((error: unknown) => {
      this.logger.warn(
        `the Slack company app still controls the bot: ${wordsOf(error)}`,
      );
    });
    this.tell(attempt, { step: 3 });
    // Before the bot's tokens are used, so that using them shows they outlive the key.
    await this.settle(bot, key);
    this.tell(attempt, { step: 4 });
    try {
      // Written before the bot is connected: a bot known by its id is never taken for a half-made one and deleted.
      const { botUserId, botName } = await this.api.identity(tokens.botToken);
      Object.assign(bot, { botUserId, botName });
      await this.dao.saveBot(bot);
      const standing = await this.connection.status();
      if (standing.state !== 'none' && !connectedOf([bot], standing)) {
        throw new Error('Slack was connected in another way meanwhile');
      }
      signal.throwIfAborted();
      await this.connection.connect(tokens, {
        workspaceId: bot.teamId,
        userId: bot.userId,
      });
    } catch (error) {
      throw new Error(
        `The bot is made, but not connected: ${signal.aborted ? 'you disconnected Slack' : wordsOf(error)}`,
        { cause: error },
      );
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
    try {
      await this.hold(keeper, key);
    } catch (error) {
      await this.giveBack(key);
      throw error;
    }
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
      if (error instanceof SlackApiError && WAITS_FOR_ADMIN.has(error.code)) {
        return null;
      }
      if (
        !(error instanceof SlackApiError) ||
        error.passing ||
        isKeyGone(error)
      ) {
        throw error;
      }
      bot.asked = false;
      await this.dao.saveBot(bot);
      if (bot.botUserId === null) {
        await this.remove(bot, key).catch((failure: unknown) => {
          this.logger.warn(
            `a Slack bot that was not installed stays: ${wordsOf(failure)}`,
          );
        });
      }
      throw error;
    }
  }

  /** Put the bot under the company app again; false when Slack knows no such app any more. */
  private async regain(
    bot: SlackCompanyBot,
    key: SlackCompanyKey,
    signal?: AbortSignal,
  ): Promise<boolean> {
    try {
      await patiently(
        () => this.api.takeControl(key.access, bot.appId!),
        signal,
      );
    } catch (error) {
      if (error instanceof SlackApiError && NO_SUCH_APP.has(error.code)) {
        return false;
      }
      if (
        !(error instanceof SlackApiError) ||
        error.code !== 'app_already_managed'
      ) {
        throw error;
      }
    }
    bot.controlled = true;
    await this.dao.saveBot(bot);
    return true;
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
    bot.controlled = false;
    await this.dao.saveBot(bot);
  }

  /** The row stays until the key is given back. */
  private async remove(
    bot: SlackCompanyBot,
    key: SlackCompanyKey,
  ): Promise<void> {
    const { appId } = bot;
    if (appId !== null && (bot.controlled || (await this.regain(bot, key)))) {
      try {
        await patiently(() => this.api.deleteApp(key.access, appId));
      } catch (error) {
        if (!(error instanceof SlackApiError) || !NO_SUCH_APP.has(error.code)) {
          throw error;
        }
      }
    }
    Object.assign(bot, { appId: null, controlled: false, asked: false });
    await this.dao.saveBot(bot);
  }

  /** The row says that there is a key before the Keychain holds it, so none is ever forgotten there. */
  private async hold(
    bot: SlackCompanyBot,
    key: SlackCompanyKey,
  ): Promise<void> {
    bot.keySince ??= new Date();
    await this.dao.saveBot(bot);
    await this.secrets.writeKey(bot.id, key);
  }

  /** The key kept for the bot, renewed where it ran out; null once there is none that works. */
  private async heldKey(bot: SlackCompanyBot): Promise<SlackCompanyKey | null> {
    if (bot.keySince === null) {
      return null;
    }
    const key = await this.secrets.readKey(bot.id);
    if (
      key !== null &&
      (key.expiresAt === null || key.expiresAt - RENEW_BEFORE_MS > Date.now())
    ) {
      return key;
    }
    if (key !== null && key.refresh !== null) {
      try {
        const fresh = await this.api.renewKey(bot.clientId, key.refresh);
        await this.secrets.writeKey(bot.id, fresh);
        return fresh;
      } catch (error) {
        if (!(error instanceof SlackApiError) || error.passing) {
          throw error;
        }
      }
    }
    await this.forgetKey(bot);
    return null;
  }

  /** Give the key back unless something of the bot's still needs it; whether Slack took it. One it did not take is kept and given back later. */
  private async settle(
    bot: SlackCompanyBot,
    key: SlackCompanyKey,
  ): Promise<boolean> {
    if (bot.keySince === null) {
      return true;
    }
    if (bot.asked || bot.controlled) {
      this.tendIn(bot.asked ? LOOK_AGAIN_MS : TEND_AGAIN_MS[0]!);
      return false;
    }
    if (!(await this.giveBack(key))) {
      this.tendIn(TEND_AGAIN_MS[0]!);
      return false;
    }
    await this.forgetKey(bot);
    return true;
  }

  /** Both halves of the key: the refresh token would bring the other one back. */
  private async giveBack({
    access,
    refresh,
  }: SlackCompanyKey): Promise<boolean> {
    for (const token of [access, refresh]) {
      try {
        if (token !== null) {
          await this.api.revoke(token);
        }
      } catch (error) {
        if (isKeyGone(error)) {
          continue;
        }
        this.logger.warn(
          `Slack did not take the company app's key back: ${wordsOf(error)}`,
        );
        return false;
      }
    }
    return true;
  }

  /** The Keychain first: a row without its key is only asked for a new sign-in. The row of the connected bot stays without an app too. */
  private async forgetKey(bot: SlackCompanyBot): Promise<void> {
    if (bot.keySince !== null) {
      await this.secrets.delete(bot.id);
      bot.keySince = null;
    }
    const over =
      bot.appId === null && !connectedOf([bot], await this.connection.status());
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

  private async tend(): Promise<void> {
    let again: number | null = null;
    const soon = (): void => {
      again = TEND_AGAIN_MS[Math.min(this.tries, TEND_AGAIN_MS.length - 1)]!;
    };
    await this.works
      .run(WORK, async () => {
        for (const bot of await this.bots()) {
          if (bot.keySince === null || this.destroyed) {
            continue;
          }
          if (this.goesOn(bot)) {
            soon();
            continue;
          }
          try {
            if ((await this.letGo(bot)) === 'admin') {
              again ??= LOOK_AGAIN_MS;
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

  /** Whether the user is still at this bot: it is being worked on, or its install waits for their next press. */
  private goesOn(bot: SlackCompanyBot): boolean {
    const { attempt } = this;
    if (attempt?.bot?.id !== bot.id) {
      return false;
    }
    return (
      attempt.phase === 'working' ||
      (attempt.phase === 'failed' &&
        attempt.purpose === 'join' &&
        bot.botUserId === null &&
        bot.keySince !== null &&
        Date.now() - bot.keySince.getTime() < UNFINISHED_MS)
    );
  }

  /** End what the key of one bot is kept for, and then the key; an error where it has to be tried again. */
  private async letGo(bot: SlackCompanyBot): Promise<'admin' | 'done'> {
    if (bot.keySince === null) {
      return 'done';
    }
    const old = Date.now() - bot.keySince.getTime() > KEEP_KEY_MS;
    const status = await this.connection.status();
    const elsewhere =
      bot.botUserId === null &&
      status.state !== 'none' &&
      !connectedOf([bot], status);
    if (bot.asked && !old && !elsewhere) {
      return 'admin';
    }
    const key = await this.heldKey(bot);
    if (key === null) {
      if (bot.appId !== null) {
        bot.asked = false;
        await this.dao.saveBot(bot);
      }
      return 'done';
    }
    try {
      await (bot.botUserId === null
        ? this.remove(bot, key)
        : this.free(bot, key));
    } catch (error) {
      if (!old && !isKeyGone(error)) {
        throw error;
      }
    }
    if (!(await this.giveBack(key)) && !old) {
      throw new Error(NOT_TAKEN_BACK);
    }
    bot.asked = false;
    await this.forgetKey(bot);
    return 'done';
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

  /** A bot that waits for an admin goes on waiting, whatever came of asking for it. */
  private fail(attempt: Attempt, problem: string): void {
    if (
      this.attempt === attempt &&
      attempt.purpose === 'join' &&
      attempt.bot?.asked === true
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
    : bots.find((bot) => [bot.botUserId, bot.replaces].includes(botUserId));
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
  return bot === null
    ? []
    : [...(bot.controlled ? [2] : []), ...(bot.keySince === null ? [] : [3])];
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
    return WORDS[error.code] ?? error.message;
  }
  return error instanceof Error ? error.message : String(error);
}
