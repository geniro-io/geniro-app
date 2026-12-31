import { Injectable } from '@nestjs/common';
import { BaseException } from '@packages/common';

import type { HomeCardChannel } from '../machines.types';
import { HomeAsks, MAC_LEFT_CODE } from './home-asks.service';

export interface CardRefusal {
  ok: false;
  code: string;
  message: string;
  /** What the agent is answered with, where a code and a sentence do not say it. */
  answer?: unknown;
}

/** A checked card: what its row shows, and all its write needs. */
export type PreparedCard<Card> =
  { ok: true; toolName: string; input: unknown; card: Card } | CardRefusal;

/** The user's press on a card. */
export interface CardPress {
  runId: string;
  requestId: string;
  answer?: string;
  optionId?: string;
}

export interface CardKeeper<Args, Card, Outcome> {
  /** Runs the write's own checks and builds the card; never writes. */
  prepare(
    args: Args,
    asker: { runId: string; memberId: string },
  ): Promise<PreparedCard<Card>>;
  /** Checks again what the card pinned, and writes it. */
  write(card: Card, press: CardPress): Promise<Outcome>;
}
type AnyKeeper = CardKeeper<unknown, unknown, unknown>;

/** A press that did not reach the write there, or whose answer was lost. */
export function notWrittenThere(
  error: unknown,
):
  | { status: 'not-saved'; reason: string }
  | { status: 'unavailable'; reason: string; unconfirmed: true } {
  const reason = error instanceof Error ? error.message : String(error);
  return error instanceof BaseException && error.errorCode === MAC_LEFT_CODE
    ? { status: 'unavailable', reason, unconfirmed: true }
    : { status: 'not-saved', reason };
}

/**
 * The cards by which an agent changes what a Geniro keeps: its settings,
 * projects, teams, schedules. A chat another Geniro started works on that one's:
 * it is asked there, and its row is written where the chat runs.
 */
@Injectable()
export class HomeCards {
  private readonly keepers = new Map<HomeCardChannel, AnyKeeper>();

  private readKept: (channel: HomeCardChannel) => Promise<unknown[]> = () =>
    Promise.resolve([]);

  constructor(private readonly home: HomeAsks) {}

  useKept(read: (channel: HomeCardChannel) => Promise<unknown[]>): void {
    this.readKept = read;
  }

  /** The cards of chats on other machines that wait for their press here. */
  kept<Card>(channel: HomeCardChannel): Promise<Card[]> {
    return this.readKept(channel) as Promise<Card[]>;
  }

  keeps<Args, Card, Outcome>(
    channel: HomeCardChannel,
    keeper: CardKeeper<Args, Card, Outcome>,
  ): void {
    this.keepers.set(channel, keeper as unknown as AnyKeeper);
  }

  keeper(channel: HomeCardChannel): AnyKeeper {
    const keeper = this.keepers.get(channel);
    if (keeper === undefined) {
      throw new Error(`nothing here keeps ${channel} cards`);
    }
    return keeper;
  }

  isAway(runId: string): boolean {
    return this.home.isAway(runId);
  }

  /** The card as that Geniro checked it, or why there is none. */
  async prepareThere<Card>(
    channel: HomeCardChannel,
    { runId, memberId }: { runId: string; memberId: string },
    args: object,
  ): Promise<PreparedCard<Card>> {
    try {
      return (await this.home.ask(runId, {
        kind: 'cardPrepare',
        memberId,
        channel,
        args: { ...args },
      })) as PreparedCard<Card>;
    } catch (error) {
      if (!(error instanceof BaseException)) {
        throw error;
      }
      return { ok: false, code: error.errorCode, message: error.message };
    }
  }

  writeThere<Outcome>(
    channel: HomeCardChannel,
    { runId, requestId }: CardPress,
  ): Promise<Outcome> {
    return this.home.ask(runId, {
      kind: 'cardWrite',
      channel,
      request: requestId,
    }) as Promise<Outcome>;
  }
}
