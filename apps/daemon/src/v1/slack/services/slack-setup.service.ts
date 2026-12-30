import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import { BadRequestException, ConflictException } from '@packages/common';

import { registerSecret } from '../../diagnostics/utils/redact';
import { TriggerEventBus } from '../../triggers/services/trigger-events.bus';
import type { SlackSetup, SlackSetupPhase, SlackTokens } from '../slack.types';
import {
  SlackCliError,
  type SlackCliLogin,
  SlackCliService,
} from './slack-cli.service';
import { SlackConnectionService } from './slack-connection.service';

/** How long a command waits for its code; Slack does not say how long it holds. */
const COMMAND_MS = 15 * 60_000;

/** How often Slack is asked again to take the tool's sign-in back, and how many times before it is deleted without its word. */
export const SIGN_OUT_EVERY_MS = 60_000;
export const SIGN_OUT_TRIES = 15;

const NEW_COMMAND = 'Get a new command and try again';

/** What to tell the user of a refusal, by Slack's word for it. */
const WORDS: Record<string, string> = {
  invalid_challenge: `Slack did not accept this code. ${NEW_COMMAND}`,
  service_limits_exceeded:
    'This workspace already has 10 apps, the most Slack’s free plan allows. Remove one in Slack, then try again',
  app_approval_request_denied:
    'An admin of this Slack turned the app down. Ask them, or use an app you have',
  restricted_action:
    'You may not add apps to this Slack. Ask an admin, or use an app you have',
};

interface MadeApp {
  tokens: SlackTokens;
  login: SlackCliLogin;
}

/** What waits until Slack took the tool's sign-in back. */
interface Held {
  /** The page of the app that was made meanwhile. */
  appUrl: string | null;
  goOn: () => Promise<void>;
}

interface Attempt {
  stop: AbortController;
  setup: SlackSetup;
  ticket: string | null;
  timer: NodeJS.Timeout | undefined;
  held: Held | null;
}

/**
 * The setup through Slack's own command-line tool: the user signs the tool in
 * with a command and a code, it makes and installs their app, and its sign-in
 * is taken back before the app's tokens are used for anything. Until Slack
 * says so nothing is connected, unless the user goes on without its word; the
 * sign-in stays in the tool's own folder meanwhile, a quarter of an hour at most.
 */
@Injectable()
export class SlackSetupService
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(SlackSetupService.name);
  private attempt: Attempt | null = null;
  private destroyed = false;
  /** What uses the tool's folder, one after the other. */
  private work: Promise<void> = Promise.resolve();

  constructor(
    private readonly cli: SlackCliService,
    private readonly connection: SlackConnectionService,
    private readonly events: TriggerEventBus,
  ) {}

  /** A sign-in Geniro was stopped in the middle of is taken back at the next launch. */
  onApplicationBootstrap(): void {
    if (!this.cli.signedIn()) {
      this.clear();
      return;
    }
    const attempt = newAttempt('unrevoked');
    this.guarded(attempt, () =>
      this.afterSignOut(attempt, null, () => {
        this.clear();
        this.finished(attempt);
        return Promise.resolve();
      }),
    );
  }

  onModuleDestroy(): void {
    this.destroyed = true;
    clearTimeout(this.attempt?.timer);
    this.attempt?.stop.abort();
  }

  current(): SlackSetup | null {
    return this.attempt?.setup ?? null;
  }

  /** Fetch the tool and ask it for a command; what stands already goes on. */
  async start(): Promise<void> {
    if ((await this.connection.status()).state !== 'none') {
      throw new ConflictException(
        'SLACK_ALREADY_CONNECTED',
        'Slack is connected already',
      );
    }
    const phase = this.attempt?.setup.phase;
    if (
      phase === 'installing' ||
      phase === 'finishing' ||
      phase === 'unrevoked'
    ) {
      return;
    }
    this.end();
    const attempt = newAttempt('installing');
    this.attempt = attempt;
    this.events.publish();
    this.guarded(attempt, () => this.prepare(attempt));
  }

  /** The code Slack showed for the command. */
  submit(pasted: string): void {
    const code = pasted.trim();
    const { attempt } = this;
    if (attempt?.setup.phase !== 'command' || attempt.ticket === null) {
      throw new ConflictException(
        'SLACK_NO_COMMAND',
        `This command is no longer open. ${NEW_COMMAND}`,
      );
    }
    if (!/^[A-Za-z0-9]{6,40}$/.test(code)) {
      throw new BadRequestException(
        'SLACK_CODE_SHAPE',
        'That is not the code. It is letters and digits alone',
      );
    }
    registerSecret(code, 'Slack sign-in code');
    const { ticket } = attempt;
    clearTimeout(attempt.timer);
    this.tell(attempt, { phase: 'finishing' });
    this.guarded(attempt, () => this.finish(attempt, ticket, code));
  }

  /** What to do about a sign-in Slack did not take back: ask it again, or delete it here and go on without its word. */
  settleSignOut(again: boolean): void {
    const { attempt } = this;
    if (attempt?.setup.phase !== 'unrevoked' || attempt.held === null) {
      throw new ConflictException(
        'SLACK_SIGNED_OUT',
        'Nothing is left to sign out',
      );
    }
    const { appUrl, goOn } = attempt.held;
    clearTimeout(attempt.timer);
    attempt.held = null;
    this.tell(attempt, { phase: 'finishing' });
    this.guarded(attempt, async () => {
      if (again) {
        await this.afterSignOut(attempt, appUrl, goOn);
        return;
      }
      await this.cli.remove();
      await goOn();
    });
  }

  /** Give the command up. What is being made in Slack already is made to the end. */
  cancel(): void {
    if (this.attempt === null || this.attempt.setup.phase === 'finishing') {
      return;
    }
    this.end();
    this.clear();
    this.events.publish();
  }

  private async prepare(attempt: Attempt): Promise<void> {
    const { signal } = attempt.stop;
    await this.cli.prepare(signal);
    attempt.ticket = await this.cli.ticket(signal);
    attempt.timer = setTimeout(() => {
      this.tell(attempt, {
        phase: 'failed',
        command: null,
        problem: `The command ran out. ${NEW_COMMAND}`,
      });
      this.clear();
    }, COMMAND_MS).unref();
    this.tell(attempt, {
      phase: 'command',
      command: `/slackauthticket ${attempt.ticket}`,
    });
  }

  private async finish(
    attempt: Attempt,
    ticket: string,
    code: string,
  ): Promise<void> {
    let appUrl: string | null = null;
    let goOn: () => Promise<void>;
    try {
      const made = await this.makeApp(attempt, ticket, code);
      if ('tokens' in made) {
        appUrl = pageOfApp(made);
        goOn = async () => {
          this.clear();
          await this.connect(attempt, made);
          this.finished(attempt);
        };
      } else {
        const page = pageOf(made.appId);
        appUrl = page;
        goOn = () => {
          this.clear();
          this.tell(attempt, {
            phase: 'approval',
            command: null,
            appUrl: page,
          });
          return Promise.resolve();
        };
      }
    } catch (error) {
      goOn = () => Promise.reject(error);
    }
    await this.afterSignOut(attempt, appUrl, goOn);
  }

  /** Go on once Slack took the tool's sign-in back; until it says so, ask it again and tell the user. */
  private async afterSignOut(
    attempt: Attempt,
    appUrl: string | null,
    goOn: () => Promise<void>,
    tries = 1,
  ): Promise<void> {
    // Stopped with Geniro, it is taken back at the next launch.
    if (this.destroyed) {
      return;
    }
    if (await this.cli.signOut()) {
      await goOn();
      return;
    }
    this.logger.warn('Slack did not confirm that its tool is signed out');
    if (this.destroyed) {
      return;
    }
    if (attempt.stop.signal.aborted) {
      await this.cli.remove();
      return;
    }
    this.attempt ??= attempt;
    if (this.attempt !== attempt || tries >= SIGN_OUT_TRIES) {
      await this.cli.remove();
      this.tell(attempt, { appUrl });
      throw new SlackCliError(
        null,
        `Slack never said that its tool is signed out. Geniro deleted the sign-in, the only copy there was${appUrl === null ? '' : '. The app is made, but not connected. Connect it under Use an app I have'}`,
      );
    }
    attempt.held = { appUrl, goOn };
    attempt.timer = setTimeout(() => {
      attempt.held = null;
      this.tell(attempt, { phase: 'finishing' });
      this.guarded(attempt, () =>
        this.afterSignOut(attempt, appUrl, goOn, tries + 1),
      );
    }, SIGN_OUT_EVERY_MS).unref();
    this.tell(attempt, {
      phase: 'unrevoked',
      command: null,
    });
  }

  private finished(attempt: Attempt): void {
    if (this.attempt === attempt) {
      this.end();
      this.events.publish();
    }
  }

  /** The app Slack made, or where one that waits for an admin is. */
  private async makeApp(
    attempt: Attempt,
    ticket: string,
    code: string,
  ): Promise<MadeApp | { appId: string | null }> {
    const { signal } = attempt.stop;
    const login = await this.cli.login(ticket, code, signal);
    try {
      const made = await this.cli.deploy(
        login.teamId,
        () => this.tell(attempt, { created: true }),
        signal,
      );
      return made.kind === 'tokens'
        ? { tokens: made.tokens, login }
        : { appId: made.appId };
    } catch (error) {
      if (error instanceof SlackCliError && error.appId !== null) {
        await this.cli.deleteApp(error.appId).catch(() => {
          this.logger.warn('an app that was not installed stays in Slack');
          this.tell(attempt, { appUrl: pageOf(error.appId) });
        });
      }
      throw error;
    }
  }

  /** The app's tokens are used here for the first time: only after the tool's sign-in was dealt with. */
  private async connect(attempt: Attempt, app: MadeApp): Promise<void> {
    const { tokens, login } = app;
    if ((await this.connection.status()).state !== 'none') {
      throw new SlackCliError(
        null,
        'Slack was connected in another way meanwhile',
      );
    }
    try {
      await this.connection.connect(tokens, {
        workspaceId: login.teamId,
        userId: login.userId,
      });
    } catch (error) {
      this.tell(attempt, { appUrl: pageOfApp(app) });
      const ended =
        error instanceof BadRequestException &&
        error.code === 'SLACK_TOKEN_REFUSED';
      throw new SlackCliError(
        null,
        ended
          ? 'Slack ended the new app’s tokens when its tool was signed out, so nothing is connected. Install the app again in Slack, then connect it under Use an app I have'
          : `The app is made, but not connected: ${wordsOf(error)}. Connect it under Use an app I have`,
      );
    }
  }

  private guarded(attempt: Attempt, work: () => Promise<void>): void {
    this.work = this.work.then(work).catch((error: unknown) => {
      if (attempt.stop.signal.aborted) {
        return;
      }
      const known =
        error instanceof SlackCliError && error.code !== null
          ? WORDS[error.code]
          : undefined;
      if (!(error instanceof SlackCliError)) {
        this.logger.error(`the Slack setup failed: ${wordsOf(error)}`);
      }
      this.tell(attempt, {
        phase: 'failed',
        command: null,
        problem: known ?? wordsOf(error),
      });
    });
  }

  /** Let the attempt go; what it still does is told to nobody. */
  private end(): void {
    clearTimeout(this.attempt?.timer);
    this.attempt?.stop.abort();
    this.attempt = null;
  }

  /** Take back a sign-in that is left and remove the tool, once nothing uses it. */
  private clear(): void {
    this.work = this.work
      .then(async () => {
        await this.cli.signOut();
        await this.cli.remove();
      })
      .catch((error: unknown) => {
        this.logger.warn(`Slack’s tool was not removed: ${wordsOf(error)}`);
      });
  }

  private tell(attempt: Attempt, news: Partial<SlackSetup>): void {
    if (this.attempt === attempt) {
      attempt.setup = { ...attempt.setup, ...news };
      this.events.publish();
    }
  }
}

function newAttempt(phase: SlackSetupPhase): Attempt {
  return {
    stop: new AbortController(),
    setup: {
      phase,
      command: null,
      created: false,
      problem: null,
      appUrl: null,
    },
    ticket: null,
    timer: undefined,
    held: null,
  };
}

function pageOfApp({ tokens }: MadeApp): string | null {
  return pageOf(tokens.appToken.split('-')[2]);
}

function pageOf(appId: string | null | undefined): string | null {
  return appId !== null && appId !== undefined && /^A[A-Z0-9]+$/.test(appId)
    ? `https://api.slack.com/apps/${appId}`
    : null;
}

function wordsOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
