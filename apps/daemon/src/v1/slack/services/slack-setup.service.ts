import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import { BadRequestException, ConflictException } from '@packages/common';

import { registerSecret } from '../../diagnostics/utils/redact';
import { TriggerEventBus } from '../../triggers/services/trigger-events.bus';
import type { SlackSetup, SlackTokens } from '../slack.types';
import { SlackApiClient } from './slack-api.client';
import {
  SlackCliError,
  type SlackCliLogin,
  SlackCliService,
} from './slack-cli.service';
import { SlackConnectionService } from './slack-connection.service';

/** How long a command waits for its code; Slack does not say how long it holds. */
const COMMAND_MS = 15 * 60_000;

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
  /** Whether Slack took them while its tool was still signed in. */
  worked: boolean;
}

interface Attempt {
  stop: AbortController;
  setup: SlackSetup;
  ticket: string | null;
  timer: NodeJS.Timeout | undefined;
}

/**
 * The setup through Slack's own command-line tool: the user signs the tool in
 * with a command and a code, it makes and installs their app, and its sign-in
 * is taken back before the app's tokens are used for anything.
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
    private readonly api: SlackApiClient,
    private readonly connection: SlackConnectionService,
    private readonly events: TriggerEventBus,
  ) {}

  /** A sign-in Geniro was stopped in the middle of is taken back at the next launch. */
  onApplicationBootstrap(): void {
    this.clear();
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
    if (phase === 'installing' || phase === 'finishing') {
      return;
    }
    this.end();
    const attempt: Attempt = {
      stop: new AbortController(),
      setup: {
        phase: 'installing',
        command: null,
        created: false,
        problem: null,
        appUrl: null,
      },
      ticket: null,
      timer: undefined,
    };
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
        'That is not the code. Slack shows it after Confirm: letters and digits, with no spaces',
      );
    }
    registerSecret(code, 'Slack sign-in code');
    const { ticket } = attempt;
    clearTimeout(attempt.timer);
    this.tell(attempt, { phase: 'finishing' });
    this.guarded(attempt, () => this.finish(attempt, ticket, code));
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
    let made: MadeApp | null;
    let revoked = false;
    try {
      made = await this.makeApp(attempt, ticket, code);
    } finally {
      // Stopped with Geniro, it is taken back at the next launch.
      revoked = !this.destroyed && (await this.cli.signOut());
      if (!revoked) {
        this.logger.warn('Slack did not confirm that its tool is signed out');
      }
    }
    this.clear();
    if (made === null || this.destroyed) {
      return;
    }
    await this.connect(attempt, made);
    if (revoked) {
      this.end();
      this.events.publish();
    } else {
      this.tell(attempt, { phase: 'unrevoked', command: null });
    }
  }

  /** Null where the app waits for an admin. */
  private async makeApp(
    attempt: Attempt,
    ticket: string,
    code: string,
  ): Promise<MadeApp | null> {
    const { signal } = attempt.stop;
    const login = await this.cli.login(ticket, code, signal);
    try {
      const made = await this.cli.deploy(
        login.teamId,
        () => this.tell(attempt, { created: true }),
        signal,
      );
      if (made.kind === 'tokens') {
        const { tokens } = made;
        const worked = await this.api.identity(tokens.botToken).then(
          () => true,
          () => false,
        );
        return { tokens, login, worked };
      }
      this.tell(attempt, {
        phase: 'approval',
        command: null,
        appUrl: pageOf(made.appId),
      });
      return null;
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

  /** The tokens are checked only after the tool's sign-in was taken back: with it Slack could have ended them too. */
  private async connect(
    attempt: Attempt,
    { tokens, login, worked }: MadeApp,
  ): Promise<void> {
    try {
      await this.connection.connect(tokens, {
        workspaceId: login.teamId,
        userId: login.userId,
      });
    } catch (error) {
      this.tell(attempt, { appUrl: pageOf(tokens.appToken.split('-')[2]) });
      const ended =
        worked &&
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

function pageOf(appId: string | null | undefined): string | null {
  return appId !== null && appId !== undefined && /^A[A-Z0-9]+$/.test(appId)
    ? `https://api.slack.com/apps/${appId}`
    : null;
}

function wordsOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
