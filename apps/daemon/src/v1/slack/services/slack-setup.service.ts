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
import { appIdOf } from '../utils/slack-app';
import { APP_REFUSALS } from '../utils/slack-refusals';
import {
  SlackCliError,
  type SlackCliLogin,
  SlackCliService,
} from './slack-cli.service';
import { SlackConnectionService } from './slack-connection.service';

/** How long a command waits for its code; Slack does not say how long it holds. */
const COMMAND_MS = 15 * 60_000;

/** How often Slack is asked again to take the tool's sign-in back, and for how long before it is deleted. */
export const SIGN_OUT_EVERY_MS = 60_000;
export const SIGN_OUT_FOR_MS = 15 * 60_000;

const NEW_COMMAND = 'Get a new command and try again';

/** What to tell the user of a refusal, by Slack's word for it. */
const WORDS: Record<string, string> = {
  invalid_challenge: `Slack did not accept this code. ${NEW_COMMAND}`,
  ...APP_REFUSALS,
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
  /** When Slack is asked no more, by {@link Date.now}. */
  until: number;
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
 * says so nothing is connected; the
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
    const attempt = newAttempt('finishing');
    this.attempt = attempt;
    this.guarded(attempt, () =>
      this.afterSignOut(
        attempt,
        heldUntilSignedOut(null, () => this.leave(attempt)),
      ),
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

  /** Ask Slack at once to take the tool's sign-in back. */
  retrySignOut(): void {
    const { attempt } = this;
    if (attempt?.setup.phase !== 'unrevoked' || attempt.held === null) {
      throw new ConflictException(
        'SLACK_SIGNED_OUT',
        'Nothing is left to sign out',
      );
    }
    clearTimeout(attempt.timer);
    this.signOutAgain(attempt, attempt.held);
  }

  /** Give the setup up. What is being made in Slack already is made to the end, and a sign-in Slack kept is still taken back. */
  cancel(): void {
    const { attempt } = this;
    if (attempt === null || attempt.setup.phase === 'finishing') {
      return;
    }
    if (attempt.held !== null) {
      attempt.held.goOn = () => this.leave(attempt);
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
    await this.afterSignOut(attempt, heldUntilSignedOut(appUrl, goOn));
  }

  /** Go on once Slack took the tool's sign-in back; until it says so, ask it again and tell the user. */
  private async afterSignOut(attempt: Attempt, held: Held): Promise<void> {
    // Stopped with Geniro, it is taken back at the next launch.
    if (this.destroyed) {
      return;
    }
    const { appUrl, goOn, until } = held;
    if (await this.cli.signOut()) {
      this.connection.reopen();
      await goOn();
      return;
    }
    this.logger.warn('Slack did not confirm that its tool is signed out');
    if (this.destroyed) {
      return;
    }
    if (Date.now() >= until) {
      await this.cli.remove();
      this.connection.reopen();
      this.tell(attempt, { appUrl });
      throw new SlackCliError(
        null,
        `Slack never said that its tool is signed out. Geniro deleted the sign-in, the only copy there was${appUrl === null ? '' : '. The app is made, but not connected. Connect it under Use an app I have'}`,
      );
    }
    attempt.held = held;
    attempt.timer = setTimeout(
      () => this.signOutAgain(attempt, held),
      SIGN_OUT_EVERY_MS,
    ).unref();
    this.tell(attempt, { phase: 'unrevoked', command: null, appUrl });
  }

  private signOutAgain(attempt: Attempt, held: Held): void {
    attempt.held = null;
    this.tell(attempt, { phase: 'finishing' });
    this.guarded(attempt, () => this.afterSignOut(attempt, held));
  }

  /** Remove the tool and end the setup with nothing more to say. */
  private leave(attempt: Attempt): Promise<void> {
    this.clear();
    this.finished(attempt);
    return Promise.resolve();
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
    const signingIn = await this.connection.whileNoneStands(() =>
      this.cli.login(ticket, code, signal),
    );
    if (signingIn === null) {
      throw new SlackCliError(
        null,
        'Slack was connected in another way meanwhile',
      );
    }
    const login = await signingIn.begun;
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

function heldUntilSignedOut(
  appUrl: string | null,
  goOn: () => Promise<void>,
): Held {
  return { appUrl, goOn, until: Date.now() + SIGN_OUT_FOR_MS };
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
  return pageOf(appIdOf(tokens.appToken));
}

function pageOf(appId: string | null | undefined): string | null {
  return appId !== null && appId !== undefined && /^A[A-Z0-9]+$/.test(appId)
    ? `https://api.slack.com/apps/${appId}`
    : null;
}

function wordsOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
