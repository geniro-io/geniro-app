import { Injectable } from '@nestjs/common';
import { ConflictException } from '@packages/common';

import {
  type ItemWire,
  type PressTrace,
  type RunWire,
  UI_OBSCURED_MASK,
} from '../chat.types';
import { ItemDao } from '../dao/item.dao';
import { assertNothingWithheld } from '../utils/failed-turn';
import { itemToWire } from '../utils/item-wire';
import { literalAnswer, type SentWords } from '../utils/literal-answer';

/** The shared replay boundary for chat, team and call-message sends. */
@Injectable()
export class MessageSendService {
  private readonly pending = new Map<string, Promise<void>>();
  private readonly starting = new Map<string, Promise<RunWire>>();

  constructor(private readonly items: ItemDao) {}

  async send(
    runId: string,
    text: string,
    clientMessageId: string | undefined,
    deliver: () => Promise<ItemWire>,
    pressTrace?: PressTrace,
    /** {@link SendExtras.resends}: a message already sent again is answered with that row. */
    resends: readonly string[] = [],
  ): Promise<ItemWire> {
    if (clientMessageId === undefined && resends.length === 0) {
      return deliver();
    }
    await this.assertResendable(runId, text, resends);
    // Reserve synchronously: concurrent retries must not both see no row and
    // deliver before either one's message has been committed.
    const previous = this.pending.get(runId) ?? Promise.resolve();
    let release!: () => void;
    const current = new Promise<void>((resolve) => {
      release = resolve;
    });
    this.pending.set(runId, current);
    await previous;
    try {
      const resent =
        resends.length === 0
          ? null
          : await this.items.userMessageResending(runId, resends);
      if (resent !== null) {
        const wire = itemToWire(resent);
        if (textOf(wire) !== text) {
          throw new ConflictException(
            'ALREADY_RESENT',
            'this message was already sent again, so it is not sent a second time',
          );
        }
        return wire;
      }
      if (clientMessageId === undefined) {
        return await deliver();
      }
      const item = await this.items.userMessageByClientId(
        runId,
        clientMessageId,
      );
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
      const delivered = await deliver();
      // A row can precede a rejected startup; only successful sends are replayable.
      return itemToWire(
        await this.items.acknowledgeUserMessage(
          runId,
          delivered.id,
          clientMessageId,
          pressTrace,
        ),
      );
    } finally {
      release();
      if (this.pending.get(runId) === current) {
        this.pending.delete(runId);
      }
    }
  }

  /** Text without the mask is the user's own, whatever the messages it stands for hid. */
  private async assertResendable(
    runId: string,
    text: string,
    resends: readonly string[],
  ): Promise<void> {
    if (resends.length === 0 || !text.includes(UI_OBSCURED_MASK)) {
      return;
    }
    const asked = await this.items.userMessagesDelivered(runId, resends);
    assertNothingWithheld(
      asked.length > 0 ? asked : [{ payload: JSON.stringify({ text }) }],
    );
  }

  /** The words a message goes out with: a card's answer sent again is still no command. */
  async wordsOf(
    runId: string,
    words: SentWords,
    resends: readonly string[],
  ): Promise<SentWords> {
    const literal = literalAnswer(words.text);
    return words.storedText === undefined &&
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
