import { isDeepStrictEqual } from 'node:util';

import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { z } from 'zod';

import {
  type GoalAsker,
  type GoalChangeCardInput,
  type GoalCheckCardInput,
  HOST_GOAL_CHECK_CARD,
  type OwnedCardHost,
} from '../chat.types';
import { ItemDao } from '../dao/item.dao';
import { RunDao } from '../dao/run.dao';
import { parseJsonColumn } from '../utils/json-util';
import { KeyedChain } from '../utils/keyed-chain';
import { GoalCheckService } from './goal-check.service';
import { GoalsService, type StandingGoalCard } from './goals.service';
import { HostWakeBus } from './host-wake.bus';
import { ProfileIdentityService } from './profile-identity.service';

/** What draws a goal card and writes its rows: the chat's side, or the team's. */
export type GoalCardHost = Pick<
  OwnedCardHost,
  | 'raiseOwnedCard'
  | 'trackOwnedCard'
  | 'retireOwnedCard'
  | 'recordOwnedCardVerdict'
>;

const CardIdSchema = z.object({ id: z.string() });
const DrawnCardSchema = CardIdSchema.extend({ input: z.unknown() });

/**
 * The cards goals raise: one per run for the commands an agent set as checks,
 * and one per protected goal an agent asks to change. What stands is read from
 * the goals themselves, so a card always shows what its press will do: one
 * whose goal or command moved on is retired, and one that gained or lost a
 * command is put up again. An answer is for what its card was drawn with.
 */
@Injectable()
export class GoalCardsService implements OnModuleInit {
  private readonly logger = new Logger(GoalCardsService.name);
  private readonly hosts = new Map<'chat' | 'team', GoalCardHost>();
  /** The cards up, by run and request id, as they were drawn. */
  private readonly up = new Map<string, Map<string, StandingGoalCard>>();
  private readonly syncs = new KeyedChain();

  constructor(
    private readonly em: EntityManager,
    private readonly goals: GoalsService,
    private readonly checks: GoalCheckService,
    private readonly runDao: RunDao,
    private readonly itemDao: ItemDao,
    private readonly wakes: HostWakeBus,
    private readonly profiles: ProfileIdentityService,
  ) {}

  onModuleInit(): void {
    this.goals.onEffects(({ runId, cardsChanged }) => {
      if (cardsChanged) {
        void this.sync(runId);
      }
    });
  }

  /** Registered by the service that writes that kind of run's cards; this one may import neither. */
  useHost(kind: 'chat' | 'team', host: GoalCardHost): void {
    this.hosts.set(kind, host);
  }

  /** Put up, redraw and retire until the cards up are the ones the goals stand on. Never throws. */
  sync(runId: string): Promise<void> {
    return this.syncs.run(runId, async () => {
      try {
        await this.syncNow(runId);
      } catch (err) {
        this.logger.error(
          `run ${runId}: its goal cards could not be put up: ${errorText(err)}`,
        );
      }
    });
  }

  /** The run was archived: nobody can answer its cards, and its commands stay unallowed. */
  async retireRun(runId: string): Promise<void> {
    await this.goals.forgetCards(runId);
    await this.sync(runId);
  }

  /** Track again, at boot, every card a previous launch left up. */
  async rehydrate(): Promise<void> {
    try {
      for (const runId of await this.profiles.ownedIdsOf(
        await this.goals.runsWithCards(),
      )) {
        const host = await this.hostOf(runId);
        const closed = await this.closedCards(runId);
        const standing = await this.goals.cards(runId);
        const drawn = await this.drawnInputs(
          runId,
          standing.map((card) => card.requestId),
        );
        for (const card of standing) {
          if (closed.has(card.requestId)) {
            await this.goals.dropCard(runId, card.requestId);
            continue;
          }
          const input = drawn.get(card.requestId);
          if (input === undefined) {
            continue;
          }
          // A change card's goal is as it was drawn, or the change is gone (`basisHolds`).
          if (
            card.toolName === HOST_GOAL_CHECK_CARD &&
            !isDeepStrictEqual(input, card.input)
          ) {
            this.remember(runId, {
              ...card,
              input: input as typeof card.input,
            });
            continue;
          }
          this.remember(runId, card);
          await host.trackOwnedCard(
            runId,
            card.requestId,
            { toolName: card.toolName, input: { ...card.input } },
            this.responder(runId, card),
          );
        }
        // One never drawn, or drawn before its goals changed, goes up as they stand now.
        await this.sync(runId);
      }
    } catch (err) {
      this.logger.error(`goal cards rehydration failed: ${errorText(err)}`);
    }
  }

  private async syncNow(runId: string): Promise<void> {
    const host = await this.hostOf(runId);
    let standing = await this.goals.cards(runId);
    const drawn = this.up.get(runId) ?? new Map<string, StandingGoalCard>();
    // A change card shows what it was raised on: a goal that moved on retires it.
    const outdated = standing.filter((card) => {
      const shown = drawn.get(card.requestId);
      return (
        card.toolName === HOST_GOAL_CHECK_CARD &&
        shown !== undefined &&
        !sameCard(shown, card)
      );
    });
    for (const card of outdated) {
      await this.goals.moveCard(runId, card.requestId);
    }
    if (outdated.length > 0) {
      standing = await this.goals.cards(runId);
    }
    const ids = new Set(standing.map((card) => card.requestId));
    for (const [requestId, card] of [...drawn]) {
      if (!ids.has(requestId)) {
        drawn.delete(requestId);
        await host.retireOwnedCard(runId, requestId, card.toolName);
      }
    }
    for (const card of standing) {
      if (drawn.has(card.requestId)) {
        continue;
      }
      this.remember(runId, card);
      try {
        await host.raiseOwnedCard(
          runId,
          card.requestId,
          { toolName: card.toolName, input: { ...card.input } },
          this.responder(runId, card),
        );
      } catch (err) {
        this.logger.warn(
          `run ${runId}: a goal card could not be raised: ${errorText(err)}`,
        );
        this.up.get(runId)?.delete(card.requestId);
        await this.goals.dropCard(runId, card.requestId);
      }
    }
  }

  private remember(runId: string, card: StandingGoalCard): void {
    const drawn = this.up.get(runId) ?? new Map<string, StandingGoalCard>();
    drawn.set(card.requestId, card);
    this.up.set(runId, drawn);
  }

  private responder(
    runId: string,
    card: StandingGoalCard,
  ): (allow: boolean, note?: string) => void {
    return (allow, note) => {
      // Read as the answer is taken: a Stop pressed after it starts nothing.
      const stops = this.checks.stopsOf(runId);
      void this.syncs
        .run(runId, () => this.answer(runId, card, allow, note, stops))
        .catch((err: unknown) =>
          this.logger.error(
            `run ${runId}: the answer on a goal card was lost: ${errorText(err)}`,
          ),
        );
    };
  }

  private async answer(
    runId: string,
    card: StandingGoalCard,
    allow: boolean,
    note: string | undefined,
    stops: number,
  ): Promise<void> {
    this.up.get(runId)?.delete(card.requestId);
    const host = await this.hostOf(runId);
    await host.recordOwnedCardVerdict(
      runId,
      card.requestId,
      allow,
      note === undefined ? {} : { answer: note },
    );
    if (card.toolName === HOST_GOAL_CHECK_CARD) {
      await this.answerCommands(runId, card, allow, note, stops);
    } else {
      await this.answerChange(runId, card, allow, note);
    }
  }

  private async answerCommands(
    runId: string,
    card: StandingGoalCard,
    allow: boolean,
    note: string | undefined,
    stops: number,
  ): Promise<void> {
    const goals = await this.checks.answerCard(
      runId,
      card.requestId,
      (card.input as GoalCheckCardInput).commands,
      allow,
      stops,
    );
    if (allow || goals.length === 0) {
      return;
    }
    const ids = goals.map(({ id }) => id).join(', ');
    await this.tell(
      runId,
      card,
      `[geniro] The user did not allow the check command of ${ids}, so the check came off and nothing was run.${said(note)} The goal is open: set another command, or close it on your own evidence.`,
      `You did not allow the check of ${goals.map(({ text: goal }) => `“${goal}”`).join(', ')}`,
    );
  }

  private async answerChange(
    runId: string,
    card: StandingGoalCard,
    allow: boolean,
    note: string | undefined,
  ): Promise<void> {
    const answered = await this.goals.answerChangeCard(
      runId,
      card.requestId,
      allow,
    );
    if (
      answered === null ||
      (await this.runDao.threadOutcomeOf(runId, this.em.fork())) !== null
    ) {
      return;
    }
    const { goalId, kind, before } = card.input as GoalChangeCardInput;
    const asked =
      kind === 'drop' ? 'drop' : kind === 'remove' ? 'remove' : 'change';
    await this.tell(
      runId,
      card,
      allow
        ? `[geniro] The user accepted your request to ${asked} ${goalId}, exactly as you asked.${said(note)}`
        : `[geniro] The user kept ${goalId} as it is: your request to ${asked} it was not applied.${said(note)} Meet the goal as it stands.`,
      allow
        ? `You accepted the agent's request to ${asked} “${before.text}”`
        : `You kept “${before.text}” as it is`,
    );
  }

  private async tell(
    runId: string,
    card: StandingGoalCard,
    text: string,
    row: string,
  ): Promise<void> {
    const asker: GoalAsker | null = card.asker;
    if (asker === null) {
      return;
    }
    this.wakes.publish({
      key: `goal-card:${card.requestId}`,
      owner: {
        runId,
        ...asker,
        target: (await this.goals.isTeamRun(runId)) ? 'team' : 'chat',
      },
      prompt: text,
      note: text,
      row: { severity: 'info', message: row, woke: true },
      onDelivered: () => undefined,
      reopens: true,
    });
  }

  private async hostOf(runId: string): Promise<GoalCardHost> {
    const kind = (await this.goals.isTeamRun(runId)) ? 'team' : 'chat';
    const host = this.hosts.get(kind);
    if (host === undefined) {
      throw new Error(`no ${kind} service draws goal cards`);
    }
    return host;
  }

  /** What the row of each of these cards shows the user. */
  private async drawnInputs(
    runId: string,
    requestIds: readonly string[],
  ): Promise<Map<string, unknown>> {
    const rows = await this.itemDao.rowsByPayloadId(
      runId,
      ['approval_request'],
      requestIds,
      undefined,
      this.em.fork(),
    );
    return new Map(
      rows.flatMap((row): [string, unknown][] => {
        const parsed = DrawnCardSchema.safeParse(parseJsonColumn(row.payload));
        return parsed.success ? [[parsed.data.id, parsed.data.input]] : [];
      }),
    );
  }

  /** The cards of the run whose rows already say how they were answered. */
  private async closedCards(runId: string): Promise<Set<string>> {
    const rows = await this.itemDao.rowsOfKinds(
      runId,
      ['approval_verdict', 'unanswerable'],
      undefined,
      this.em.fork(),
    );
    return new Set(
      rows.flatMap((row) => {
        const parsed = CardIdSchema.safeParse(parseJsonColumn(row.payload));
        return parsed.success ? [parsed.data.id] : [];
      }),
    );
  }
}

function sameCard(a: StandingGoalCard, b: StandingGoalCard): boolean {
  return JSON.stringify(a.input) === JSON.stringify(b.input);
}

function said(note: string | undefined): string {
  return note === undefined || note.trim() === ''
    ? ''
    : ` They wrote: "${note.trim()}".`;
}

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
