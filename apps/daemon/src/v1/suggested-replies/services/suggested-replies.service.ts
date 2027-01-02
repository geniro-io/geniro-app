import { randomUUID } from 'node:crypto';

import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';

import { PLAIN_ASK_TIMEOUT_MS } from '../../agents/adapters/adapter.types';
import { AgentAdapterRegistry } from '../../agents/services/agent-adapter.registry';
import { AgentEventBus } from '../../agents/services/agent-events.bus';
import { EffortsService } from '../../agents/services/efforts.service';
import { ThreadExcerptService } from '../../agents/services/thread-excerpt.service';
import { publishAskSpend } from '../../agents/utils/ask-spend';
import { sanitizeModelParameters } from '../../agents/utils/model-parameters';
import { BackgroundAccountsService } from '../../background-jobs/services/background-accounts.service';
import { UsageEventDao } from '../../stats/dao/usage-event.dao';
import { localDateKey } from '../../stats/utils/usage-fold';
import {
  type SuggestedReplyCount,
  SuggestedReplyDayDao,
} from '../dao/suggested-reply-day.dao';
import {
  SUGGESTED_REPLY_FIGURES_DAYS,
  type SuggestedReplyFigures,
  type SuggestedReplyNoneReason,
  type SuggestedReplyOutcome,
  type SuggestedReplyReported,
  type SuggestedReplyWire,
  type SuggestedReplyWriter,
} from '../suggested-replies.types';
import { AskSlots } from '../utils/ask-slots';
import { readSuggestedReply } from '../utils/suggested-reply';
import {
  SUGGESTED_REPLY_SYSTEM_PROMPT,
  suggestedReplyPrompt,
} from '../utils/suggested-reply-prompt';
import { SuggestedRepliesConfigService } from './suggested-replies-config.service';
import {
  type AnsweredThread,
  SuggestedReplyThreadService,
} from './suggested-reply-thread.service';
import {
  SuggestedReplyWriterService,
  writerKey,
} from './suggested-reply-writer.service';

const THREADS_HELD = 200;
/** A thinking answer outlasts the ordinary ask. */
const EFFORT_ASK_TIMEOUT_MS = 60_000;
/** A request, its wait for a slot included. TWINS: the gateway's `suggestedReplyMs` and the renderer's `SUGGESTED_REPLY_TIMEOUT_MS` outlive it. */
const ANSWER_WITHIN_MS = 70_000;
const ASKS_AT_ONCE = 2;
export const ASKS_PER_DAY = 300;
/** After this many shown in a row with none used, only every {@link RESTING_EVERY}th answer is asked about. */
export const UNUSED_BEFORE_REST = 20;
export const RESTING_EVERY = 4;

/** What one answer of a thread came to, kept so it is asked about once. */
type Held =
  /** `writer` is who was asked, null where nobody was. */
  | { none: SuggestedReplyNoneReason; writer: SuggestedReplyWriter | null }
  | {
      id: string;
      text: string;
      writer: SuggestedReplyWriter;
      chanceBand: string;
      reported: Set<SuggestedReplyOutcome>;
    };

interface HeldThread {
  afterSeq: number;
  /** `passes`: a reason that may be gone at the next request, so nothing is kept. */
  held: Promise<Held | (Extract<Held, { none: unknown }> & { passes: true })>;
}

/**
 * The user's likely next message in a thread, asked of the model the settings
 * name when a client shows the thread. One request for each answer of the
 * agent and each writer of it, whoever asks and however often; its text is held
 * in memory only.
 */
@Injectable()
export class SuggestedRepliesService implements OnModuleInit {
  private readonly logger = new Logger(SuggestedRepliesService.name);
  private readonly threads = new Map<string, HeldThread>();
  private readonly slots = new AskSlots(ASKS_AT_ONCE);
  private unused: number | null = null;
  private rested = 0;
  private asking = 0;

  constructor(
    private readonly em: EntityManager,
    private readonly config: SuggestedRepliesConfigService,
    private readonly thread: SuggestedReplyThreadService,
    private readonly writers: SuggestedReplyWriterService,
    private readonly excerpts: ThreadExcerptService,
    private readonly adapters: AgentAdapterRegistry,
    private readonly accounts: BackgroundAccountsService,
    private readonly days: SuggestedReplyDayDao,
    private readonly usage: UsageEventDao,
    private readonly bus: AgentEventBus,
    private readonly efforts: EffortsService,
  ) {}

  onModuleInit(): void {
    this.bus.allDeleted().subscribe((runId) => this.threads.delete(runId));
  }

  async suggest(runId: string): Promise<SuggestedReplyWire> {
    const before = await this.readThread(runId);
    if (typeof before === 'string') {
      return this.none(runId, before, null);
    }
    const { afterSeq } = before;
    const pending = this.heldFor(before);
    const held = await pending;
    // The thread may have moved on while the model was asked.
    const now = await this.readThread(runId);
    if (typeof now === 'string' || now.afterSeq !== afterSeq) {
      return this.none(
        runId,
        typeof now === 'string' ? now : 'working',
        afterSeq,
      );
    }
    if (
      !('none' in held) &&
      (held.reported.has('used') || held.reported.has('dismissed'))
    ) {
      return this.none(runId, 'dismissed', afterSeq);
    }
    if (held.writer !== null) {
      // Who writes, and how, may have changed since this was asked.
      const writer = await this.writers.writerFor(now.run, now.memberId);
      if (typeof writer === 'string') {
        return this.none(runId, writer, afterSeq);
      }
      if (writerKey(writer) !== writerKey(held.writer)) {
        if (this.threads.get(runId)?.held === pending) {
          this.threads.delete(runId);
        }
        return this.suggest(runId);
      }
    }
    if ('none' in held) {
      return this.none(runId, held.none, afterSeq);
    }
    return {
      status: 'ready',
      id: held.id,
      text: held.text,
      reason: null,
      afterSeq,
    };
  }

  /** Count what became of a reply, each outcome of it once, whichever device tells. */
  async report(
    runId: string,
    id: string,
    outcome: SuggestedReplyOutcome,
  ): Promise<SuggestedReplyReported> {
    const held = await this.threads.get(runId)?.held;
    if (
      held === undefined ||
      'none' in held ||
      held.id !== id ||
      held.reported.has(outcome)
    ) {
      return { counted: false };
    }
    held.reported.add(outcome);
    if (outcome === 'used' || outcome === 'dismissed') {
      this.bus.publishSuggestedReplyClosed({ id });
    }
    const unused = await this.unusedInARow();
    if (outcome === 'shown') {
      this.unused = (this.unused ?? unused) + 1;
    } else if (outcome === 'used') {
      this.unused = 0;
      this.rested = 0;
    }
    await this.count(held.writer, held.chanceBand, [outcome]);
    return { counted: true };
  }

  async figures(now = new Date()): Promise<SuggestedReplyFigures> {
    const from = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() - (SUGGESTED_REPLY_FIGURES_DAYS - 1),
    );
    const sums = await this.days.sumsSince(localDateKey(from));
    const spends = await this.usage.ofPurposesSince(
      ['suggested_reply'],
      from,
      this.em.fork(),
    );
    return {
      days: SUGGESTED_REPLY_FIGURES_DAYS,
      written: sums.calls - sums.failed,
      shown: sums.shown,
      used: sums.used,
      sentAsIs: sums.sent_as_is,
      costUsd: totalOf(spends.map(({ costUsd }) => costUsd)),
      estimatedCostUsd: totalOf(
        spends.map(({ estimatedCostUsd }) => estimatedCostUsd),
      ),
      resting: await this.isResting(),
      unusedBeforeRest: UNUSED_BEFORE_REST,
    };
  }

  private async readThread(
    runId: string,
  ): Promise<AnsweredThread | SuggestedReplyNoneReason> {
    return this.config.configFor(runId).enabled
      ? this.thread.read(runId)
      : 'off';
  }

  private heldFor(thread: AnsweredThread): HeldThread['held'] {
    const runId = thread.run.id;
    const known = this.threads.get(runId);
    if (known?.afterSeq === thread.afterSeq) {
      return known.held;
    }
    const entry: HeldThread = {
      afterSeq: thread.afterSeq,
      held: this.compute(thread),
    };
    this.threads.delete(runId);
    this.threads.set(runId, entry);
    const [oldest] = this.threads.keys();
    if (this.threads.size > THREADS_HELD && oldest !== undefined) {
      this.threads.delete(oldest);
    }
    const forget = (): void => {
      if (this.threads.get(runId) === entry) {
        this.threads.delete(runId);
      }
    };
    entry.held.then((held) => {
      if ('passes' in held) {
        forget();
      }
    }, forget);
    return entry.held;
  }

  private async compute(
    thread: AnsweredThread,
  ): Promise<Awaited<HeldThread['held']>> {
    const passing = (none: SuggestedReplyNoneReason) =>
      ({ none, writer: null, passes: true }) as const;
    const writer = await this.writers.writerFor(thread.run, thread.memberId);
    if (typeof writer === 'string') {
      return passing(writer);
    }
    const account = { agentKind: writer.agent, configDir: writer.configDir };
    if (this.accounts.holdOf(account, writer.model) !== null) {
      this.writers.review();
      return passing('near_limit');
    }
    if (this.writers.isPaused(writer)) {
      return passing('not_answering');
    }
    if ((await this.isResting()) && ++this.rested % RESTING_EVERY !== 0) {
      return { none: 'resting', writer: null };
    }
    const askMs =
      writer.effort === null ? PLAIN_ASK_TIMEOUT_MS : EFFORT_ASK_TIMEOUT_MS;
    return this.slots.run(
      async () => {
        const now = await this.readThread(thread.run.id);
        if (typeof now === 'string' || now.afterSeq !== thread.afterSeq) {
          return passing(typeof now === 'string' ? now : 'working');
        }
        const today = await this.days.sumsSince(localDateKey(new Date()));
        if (today.calls + this.asking >= ASKS_PER_DAY) {
          return passing('capped');
        }
        this.asking += 1;
        try {
          return await this.ask(thread, writer);
        } finally {
          this.asking -= 1;
        }
      },
      ANSWER_WITHIN_MS - askMs,
      () => passing('busy'),
    );
  }

  private async ask(
    { run, memberId }: AnsweredThread,
    writer: SuggestedReplyWriter,
  ): Promise<Held> {
    const excerpt = await this.excerpts.read(run.id);
    if (excerpt === null) {
      return { none: 'no_answer_yet', writer: null };
    }
    const effort =
      writer.effort !== null &&
      this.efforts.accepts(
        writer.agent,
        writer.effort,
        writer.model,
        writer.configDir,
      )
        ? writer.effort
        : null;
    const { text, usage, failure, said } = await this.adapters
      .for(writer.agent)
      .askPlain(
        {
          system: SUGGESTED_REPLY_SYSTEM_PROMPT,
          prompt: suggestedReplyPrompt(excerpt.text),
          model: writer.model,
          effort,
          modelParameters: sanitizeModelParameters(writer.modelParameters),
          configDir: writer.configDir,
        },
        effort === null ? {} : { timeoutMs: EFFORT_ASK_TIMEOUT_MS },
      );
    publishAskSpend(
      this.bus,
      {
        purpose: 'suggested_reply',
        runId: run.id,
        memberId,
        agentKind: writer.agent,
        model: writer.model,
        cwd: run.cwd,
      },
      usage,
    );
    const account = { agentKind: writer.agent, configDir: writer.configDir };
    if (failure === null) {
      this.accounts.worked(account);
    } else if (failure === 'limited') {
      this.accounts.readRefusal(account, writer.model, said ?? '');
    }
    this.writers.noteAnswer(
      writer,
      failure === null
        ? 'answered'
        : failure === 'refused'
          ? 'refused'
          : 'passes',
    );
    if (text === null) {
      await this.count(writer, '', ['calls', 'failed']);
      return { none: 'not_answering', writer };
    }
    const reading = readSuggestedReply(text, excerpt.lastUserMessage);
    const chanceBand = bandOf(reading.chance);
    if (reading.status === 'none') {
      await this.count(writer, chanceBand, ['calls', 'none']);
      return { none: reading.reason, writer };
    }
    await this.count(writer, chanceBand, ['calls']);
    return {
      id: `sr_${randomUUID()}`,
      text: reading.text,
      writer,
      chanceBand,
      reported: new Set(),
    };
  }

  private async count(
    writer: SuggestedReplyWriter,
    chanceBand: string,
    counts: readonly SuggestedReplyCount[],
  ): Promise<void> {
    await this.days.add(
      {
        day: localDateKey(new Date()),
        agentKind: writer.agent,
        model: writer.model,
        chanceBand,
      },
      counts,
    );
  }

  private async isResting(): Promise<boolean> {
    return (await this.unusedInARow()) >= UNUSED_BEFORE_REST;
  }

  private async unusedInARow(): Promise<number> {
    if (this.unused === null) {
      const counted = await this.days.shownSinceUsed();
      this.unused ??= counted;
    }
    return this.unused;
  }

  private none(
    runId: string,
    reason: SuggestedReplyNoneReason,
    afterSeq: number | null,
  ): SuggestedReplyWire {
    this.logger.debug(`run ${runId}: no suggested reply (${reason})`);
    return { status: 'none', id: null, text: null, reason, afterSeq };
  }
}

/** Null, never 0, when no row states the figure. */
function totalOf(figures: readonly (number | null)[]): number | null {
  const stated = figures.flatMap((figure) => figure ?? []);
  return stated.length === 0
    ? null
    : stated.reduce((sum, figure) => sum + figure, 0);
}

/** The ten a percentage falls in, `0` to `90`; empty for none. */
function bandOf(chance: number | null): string {
  return chance === null
    ? ''
    : String(Math.min(90, Math.floor(chance / 10) * 10));
}
