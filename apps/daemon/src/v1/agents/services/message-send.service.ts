import { Injectable, Optional } from '@nestjs/common';
import { BaseException, ConflictException } from '@packages/common';

import { numberField } from '../../../utils/error-detail';
import {
  type ItemWire,
  type PressTrace,
  type RunWire,
  UI_OBSCURED_MASK,
} from '../chat.types';
import { ItemDao } from '../dao/item.dao';
import { type FailedTurnRow, withheldPress } from '../utils/failed-turn';
import { itemToWire } from '../utils/item-wire';
import { RunNoticeWriter } from './run-notice.writer';
import { SurfaceService } from './surface.service';

/** The shared replay boundary for chat, team and call-message sends. */
@Injectable()
export class MessageSendService {
  private readonly pending = new Map<string, Promise<void>>();
  private readonly starting = new Map<string, Promise<RunWire>>();

  constructor(
    private readonly items: ItemDao,
    /** The cards a refusal re-arms. Optional for the positional specs. */
    @Optional() private readonly surfaces?: SurfaceService,
    @Optional() private readonly notices?: RunNoticeWriter,
  ) {}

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
    // Ahead of the reservation: a press being delivered holds its card while it
    // waits for one, and the refusal re-arms that card.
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
          throw alreadyResent();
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

  /**
   * Refuse to send messages again when one of them hid what was typed into a
   * card: the card takes the value once more, unless a press after `afterSeq`
   * already gave it, which is answered with `entered`.
   */
  async assertNothingWithheld(
    runId: string,
    rows: readonly Pick<FailedTurnRow, 'payload'>[],
    afterSeq: number,
    entered: () => Error,
  ): Promise<void> {
    const press = rows.map(withheldPress).find((found) => found !== null);
    if (!press) {
      return;
    }
    if (await this.items.hasWithheldAfter(runId, afterSeq, press)) {
      throw entered();
    }
    const card =
      (await this.surfaces?.rearm(
        runId,
        press,
        (payload) =>
          this.notices?.cardChanged(runId, payload) ?? Promise.resolve(false),
      )) ?? null;
    throw new BaseException('RETRY_NEEDS_SECRET', 409, {
      description: `Geniro does not keep what you typed into a hidden field, so it cannot send that message again — ${
        card === null
          ? 'its card is gone or may no longer hide that field, so ask the agent for a new card with a hidden one'
          : 'type it into the card again and press its button'
      }`,
      fields: card === null ? [] : [numberField('cardSeq', card.firstSeq)],
    });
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
    if (asked.length === 0) {
      asked.push({ seq: -1, payload: JSON.stringify({ text }) });
    }
    for (const row of asked) {
      await this.assertNothingWithheld(runId, [row], row.seq, alreadyResent);
    }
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

function alreadyResent(): ConflictException {
  return new ConflictException(
    'ALREADY_RESENT',
    'this message was already sent again, so it is not sent a second time',
  );
}

function textOf({ payload }: ItemWire): unknown {
  return typeof payload === 'object' && payload !== null && 'text' in payload
    ? payload.text
    : undefined;
}
