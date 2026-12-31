import { redactSecrets } from '../../diagnostics/utils/redact';
import type {
  ThreadRemark,
  TriggerMark,
  TriggerPort,
  TriggerState,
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
import { remarkOf, writtenAt } from '../utils/slack-envelope';
import {
  type SlackApiClient,
  SlackApiError,
  type SlackSessionStatus,
} from './slack-api.client';

const STATUS_OF: Record<TriggerState, SlackSessionStatus> = {
  working: 'processing',
  waiting: 'suspended',
  idle: 'active',
};

const REACTION_OF: Record<TriggerMark, string> = {
  seen: 'eyes',
  read: '+1',
};

/** Where a chat's answers go: always the thread they were asked for in. */
export class SlackPort implements TriggerPort {
  readonly source = 'slack';
  /** Until when Slack asked not to be called, by {@link Date.now}: it limits each method on its own, and posts by the channel. */
  private readonly waits = new Map<string, number>();
  private readonly closing = new AbortController();

  constructor(
    private readonly api: SlackApiClient,
    readonly workspaceId: string,
    private readonly botUserId: string,
    private readonly botToken: string,
    /** Told of every message written, and of each one Slack refused for good. */
    private readonly onPost: (refusal: SlackApiError | null) => void,
  ) {}

  /** Nothing more goes out with this token, whoever still holds the port. */
  close(): void {
    this.closing.abort();
  }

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
      const messageId = await this.told(`post ${thread.placeId}`, () =>
        this.api.post(this.botToken, {
          channel: thread.placeId,
          threadTs: thread.rootId,
          ...drawn(view),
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
    return this.told('update', () =>
      this.api.update(this.botToken, {
        channel: thread.placeId,
        ts: messageId,
        ...drawn(view),
      }),
    );
  }

  remove(thread: TriggerThreadRef, messageId: string): Promise<void> {
    return this.told('remove', () =>
      this.api.remove(this.botToken, thread.placeId, messageId),
    );
  }

  setState(thread: TriggerThreadRef, state: TriggerState): Promise<void> {
    return this.told('state', () =>
      this.api.setStatus(this.botToken, {
        channel: thread.placeId,
        threadTs: thread.rootId,
        status: STATUS_OF[state],
      }),
    );
  }

  mark(
    thread: TriggerThreadRef,
    messageId: string,
    mark: TriggerMark,
    on: boolean,
  ): Promise<void> {
    return this.told(on ? 'mark' : 'unmark', () =>
      this.api.react(this.botToken, {
        channel: thread.placeId,
        ts: messageId,
        name: REACTION_OF[mark],
        on,
      }),
    );
  }

  async remarks(
    thread: TriggerThreadRef,
    between: { after: string | null; before: string },
  ): Promise<ThreadRemark[]> {
    const replies = await this.told('remarks', () =>
      this.api.replies(this.botToken, {
        channel: thread.placeId,
        threadTs: thread.rootId,
        signal: this.closing.signal,
        ...between,
      }),
    );
    return replies.flatMap((reply) => remarkOf(reply, this.botUserId) ?? []);
  }

  private async told<T>(limit: string, call: () => Promise<T>): Promise<T> {
    if (this.closing.signal.aborted) {
      throw new TriggerPostError('Slack was disconnected', true);
    }
    const waits = (this.waits.get(limit) ?? 0) - Date.now();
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
        this.waits.set(
          limit,
          Math.max(this.waits.get(limit) ?? 0, Date.now() + error.retryAfterMs),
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
function drawn(view: TriggerView): SlackMessage {
  return slackMessage(maskedView(view));
}
