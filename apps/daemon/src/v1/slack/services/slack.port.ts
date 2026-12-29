import { redactSecrets } from '../../diagnostics/utils/redact';
import type {
  TriggerPort,
  TriggerThreadRef,
  TriggerView,
  WrittenMessage,
} from '../../triggers/triggers.types';
import { TriggerPostError } from '../../triggers/triggers.types';
import { maskedView } from '../../triggers/utils/trigger-views';
import {
  fitsSlack,
  type SlackMessage,
  slackMessage,
} from '../utils/slack-blocks';
import { writtenAt } from '../utils/slack-envelope';
import { type SlackApiClient, SlackApiError } from './slack-api.client';

/** Where a chat's answers go: always the thread they were asked for in. */
export class SlackPort implements TriggerPort {
  readonly source = 'slack';
  /** Until when Slack asked not to be called, by {@link Date.now}. */
  private waitUntil = 0;

  constructor(
    private readonly api: SlackApiClient,
    readonly workspaceId: string,
    private readonly botToken: string,
    /** Told of every message written, and of each one Slack refused for good. */
    private readonly onPost: (refusal: SlackApiError | null) => void,
  ) {}

  /** A choice whose name holds a secret would be shown under another one, so it is made in Geniro. */
  fits(view: TriggerView): boolean {
    const masked = maskedView(view);
    return (
      fitsSlack(masked) &&
      !(
        view.kind === 'question' &&
        view.questions
          .flatMap(({ options }) => options)
          .some(({ label }) => redactSecrets(label) !== label)
      )
    );
  }

  async post(
    thread: TriggerThreadRef,
    view: TriggerView,
  ): Promise<WrittenMessage> {
    try {
      const messageId = await this.told(() =>
        this.api.post(this.botToken, {
          channel: thread.placeId,
          threadTs: thread.rootId,
          ...drawn(thread, view),
        }),
      );
      this.onPost(null);
      return { messageId, at: writtenAt(messageId) };
    } catch (error) {
      if (
        error instanceof TriggerPostError &&
        error.cause instanceof SlackApiError &&
        !error.passing
      ) {
        this.onPost(error.cause);
      }
      throw error;
    }
  }

  update(
    thread: TriggerThreadRef,
    messageId: string,
    view: TriggerView,
  ): Promise<void> {
    return this.told(() =>
      this.api.update(this.botToken, {
        channel: thread.placeId,
        ts: messageId,
        ...drawn(thread, view),
      }),
    );
  }

  private async told<T>(call: () => Promise<T>): Promise<T> {
    const waits = this.waitUntil - Date.now();
    if (waits > 0) {
      throw new TriggerPostError('Slack asked to wait', true, waits);
    }
    try {
      return await call();
    } catch (error) {
      if (!(error instanceof SlackApiError)) {
        throw error;
      }
      if (error.retryAfterMs !== null) {
        this.waitUntil = Math.max(
          this.waitUntil,
          Date.now() + error.retryAfterMs,
        );
      }
      throw new TriggerPostError(
        error.message,
        error.passing,
        error.retryAfterMs,
        { cause: error },
      );
    }
  }
}

/** The one way out to Slack: whatever is said there passes the mask first, before any of it is cut. */
function drawn(thread: TriggerThreadRef, view: TriggerView): SlackMessage {
  return slackMessage(maskedView(view), isDirect(thread));
}

function isDirect({ placeId }: TriggerThreadRef): boolean {
  return placeId.startsWith('D');
}
