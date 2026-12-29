import type {
  TriggerPort,
  TriggerThreadRef,
  TriggerView,
} from '../../triggers/triggers.types';
import { TriggerPostError } from '../../triggers/triggers.types';
import { fitsSlack, slackMessage } from '../utils/slack-blocks';
import { type SlackApiClient, SlackApiError } from './slack-api.client';

/** Where a chat's answers go: always the thread they were asked for in. */
export class SlackPort implements TriggerPort {
  readonly source = 'slack';

  constructor(
    private readonly api: SlackApiClient,
    private readonly botToken: string,
  ) {}

  fits(view: TriggerView): boolean {
    return fitsSlack(view);
  }

  post(thread: TriggerThreadRef, view: TriggerView): Promise<string> {
    return this.told(() =>
      this.api.post(this.botToken, {
        channel: thread.placeId,
        threadTs: thread.rootId,
        ...slackMessage(view, isDirect(thread)),
      }),
    );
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
        ...slackMessage(view, isDirect(thread)),
      }),
    );
  }

  private async told<T>(call: () => Promise<T>): Promise<T> {
    try {
      return await call();
    } catch (error) {
      throw error instanceof SlackApiError
        ? new TriggerPostError(error.message, error.passing)
        : error;
    }
  }
}

function isDirect({ placeId }: TriggerThreadRef): boolean {
  return placeId.startsWith('D');
}
