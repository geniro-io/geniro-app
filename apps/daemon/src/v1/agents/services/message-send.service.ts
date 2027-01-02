import { Injectable } from '@nestjs/common';
import { ConflictException } from '@packages/common';

import type { ItemWire, PressTrace, RunWire } from '../chat.types';
import { ItemDao } from '../dao/item.dao';
import { assertNothingWithheld } from '../utils/failed-turn';
import { itemToWire } from '../utils/item-wire';
import { literalAnswer, type SentWords } from '../utils/literal-answer';
import { managerReplyKey, withReplyNotes } from '../utils/manager-reply';
import { arriving, handOver, waitingItsTurn } from '../utils/run-arrivals';

/** What the thread says of a message about to go out. */
export interface ThreadRead {
  /** The words it goes out with: a card's answer sent again is still no command. */
  said: SentWords;
  /** The "not sent" messages it sends again. */
  resent: Awaited<ReturnType<ItemDao['userMessagesDelivered']>>;
  /** Whether the event loop turned meanwhile: what the sender read of the run before is then old. */
  paused: boolean;
}

/** The shared replay boundary for chat, team and call-message sends. */
@Injectable()
export class MessageSendService {
  private readonly pending = new Map<string, Promise<void>>();
  private readonly starting = new Map<string, Promise<RunWire>>();

  constructor(private readonly items: ItemDao) {}

  async send(
    runId: string,
    words: SentWords,
    clientMessageId: string | undefined,
    deliver: (read: ThreadRead) => Promise<ItemWire>,
    pressTrace?: PressTrace,
    /** {@link SendExtras.resends}: a message already sent again is answered with that row. */
    resends: readonly string[] = [],
    fromManager = false,
  ): Promise<ItemWire> {
    if (clientMessageId === undefined && resends.length === 0) {
      return deliver({ said: words, resent: [], paused: false });
    }
    // Reserve synchronously: concurrent retries must not both see no row and
    // deliver before either one's message has been committed.
    const previous = this.pending.get(runId);
    let release!: () => void;
    const current = new Promise<void>((resolve) => {
      release = resolve;
    });
    this.pending.set(runId, current);
    try {
      if (previous !== undefined) {
        waitingItsTurn(runId);
        await previous;
      }
      return await arriving(runId, () =>
        this.sendOnce(
          runId,
          words,
          clientMessageId,
          deliver,
          pressTrace,
          resends,
          fromManager,
        ),
      );
    } finally {
      release();
      if (this.pending.get(runId) === current) {
        this.pending.delete(runId);
      }
    }
  }

  private async sendOnce(
    runId: string,
    words: SentWords,
    clientMessageId: string | undefined,
    deliver: (read: ThreadRead) => Promise<ItemWire>,
    pressTrace: PressTrace | undefined,
    resends: readonly string[],
    fromManager: boolean,
  ): Promise<ItemWire> {
    const text = words.storedText ?? words.text;
    const resent = await this.assertResendable(runId, text, resends);
    const again =
      resends.length === 0
        ? null
        : await this.items.userMessageResending(runId, resends);
    if (again !== null) {
      const wire = itemToWire(again);
      if (textOf(wire) !== text) {
        throw new ConflictException(
          'ALREADY_RESENT',
          'this message was already sent again, so it is not sent a second time',
        );
      }
      return wire;
    }
    const item =
      clientMessageId === undefined
        ? null
        : await this.items.userMessageByClientId(runId, clientMessageId);
    if (item !== null) {
      const wire = itemToWire(item);
      if (textOf(wire) !== text) {
        throw new ConflictException(
          'CLIENT_MESSAGE_ID_CONFLICT',
          'this message id was already used for different text',
        );
      }
      return wire;
    }
    const said = withReplyNotes(
      await this.wordsOf(runId, words, resends),
      fromManager && clientMessageId !== undefined
        ? [managerReplyKey(clientMessageId)]
        : [],
    );
    const delivered = await handOver(runId, () =>
      deliver({ said, resent, paused: true }),
    );
    if (clientMessageId === undefined) {
      return delivered;
    }
    // A row can precede a rejected startup; only successful sends are replayable.
    return itemToWire(
      await this.items.acknowledgeUserMessage(
        runId,
        delivered.id,
        clientMessageId,
        pressTrace,
        fromManager,
      ),
    );
  }

  private async assertResendable(
    runId: string,
    text: string,
    resends: readonly string[],
  ): Promise<ThreadRead['resent']> {
    if (resends.length === 0) {
      return [];
    }
    const asked = await this.items.userMessagesDelivered(runId, resends);
    assertNothingWithheld(
      asked.length > 0 ? asked : [{ payload: JSON.stringify({ text }) }],
    );
    return asked;
  }

  private async wordsOf(
    runId: string,
    words: SentWords,
    resends: readonly string[],
  ): Promise<SentWords> {
    const literal = literalAnswer(words.text);
    return resends.length > 0 &&
      words.storedText === undefined &&
      literal.storedText !== undefined &&
      (await this.items.isLiteralAnswer(runId, resends, words.text))
      ? literal
      : words;
  }

  /**
   * Start the run a client named once: a repeat of the same press, its first
   * answer lost, is answered with the run that press started.
   */
  startRun(
    runId: string | undefined,
    started: (runId: string) => Promise<RunWire | undefined>,
    start: () => Promise<RunWire>,
  ): Promise<RunWire> {
    if (runId === undefined) {
      return start();
    }
    const inFlight = this.starting.get(runId);
    if (inFlight !== undefined) {
      return inFlight;
    }
    const starting = (async () => (await started(runId)) ?? start())().finally(
      () => this.starting.delete(runId),
    );
    this.starting.set(runId, starting);
    return starting;
  }
}

function textOf({ payload }: ItemWire): unknown {
  return typeof payload === 'object' && payload !== null && 'text' in payload
    ? payload.text
    : undefined;
}
