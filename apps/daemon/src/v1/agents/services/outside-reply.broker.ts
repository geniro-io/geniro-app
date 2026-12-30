import { Injectable, Logger } from '@nestjs/common';

export type OutsideReplyAnswer =
  | {
      status: 'sent';
      /** Where it stands now, such as `Slack`. */
      place: string;
      /** What the user wrote there since the last answer that closed a turn, oldest first. */
      asked: string[];
    }
  | { status: 'refused'; reason: string }
  | { status: 'failed'; reason: string };

export interface OutsideReplyHandler {
  /** Whether the chat was started from a messenger and is still answered there. */
  offers(runId: string): boolean;
  reply(runId: string, text: string): Promise<OutsideReplyAnswer>;
}

/** Where the triggers module answers `post_reply` of geniro's own MCP server, which may not import it. */
@Injectable()
export class OutsideReplyBroker {
  private readonly logger = new Logger(OutsideReplyBroker.name);
  private handler: OutsideReplyHandler | null = null;

  install(handler: OutsideReplyHandler): () => void {
    this.handler = handler;
    return () => {
      if (this.handler === handler) {
        this.handler = null;
      }
    };
  }

  offers(runId: string): boolean {
    return this.handler?.offers(runId) ?? false;
  }

  async reply(runId: string, text: string): Promise<OutsideReplyAnswer> {
    try {
      return (
        (await this.handler?.reply(runId, text)) ?? {
          status: 'refused',
          reason: 'this chat is not answered outside Geniro',
        }
      );
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      this.logger.warn(`an answer was not posted: ${reason}`);
      return { status: 'failed', reason };
    }
  }
}
