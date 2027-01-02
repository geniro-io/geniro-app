import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';

import { ItemDao } from '../../agents/dao/item.dao';
import { RunDao } from '../../agents/dao/run.dao';
import { ApprovalRegistry } from '../../agents/services/approval-registry';
import {
  asRecord,
  asString,
  parseJsonColumn,
} from '../../agents/utils/json-util';
import { KeyedChain } from '../../agents/utils/keyed-chain';
import {
  foldTaskLists,
  readTaskAnnouncement,
} from '../../agents/utils/task-list-fold';
import { TriggerThreadDao } from '../dao/trigger-thread.dao';
import type { TriggerMessage } from '../entity/trigger-message.entity';
import type { TriggerThread } from '../entity/trigger-thread.entity';
import {
  type ProgressStep,
  type TriggerMark,
  type TriggerPort,
  TriggerPostError,
  type TriggerState,
  type TriggerView,
} from '../triggers.types';
import { everyRow } from '../utils/own-rows';
import { isWorking } from '../utils/trigger-start';
import { TriggerPorts } from './trigger-ports.registry';
import { TriggerRepliesService } from './trigger-replies.service';

/** A source lets a sign of work go out by itself; Slack does after an hour. */
export const RENEW_MS = 30 * 60_000;
/** The least time between two edits of the list of steps. */
export const PROGRESS_EVERY_MS = 3_000;
const AGAIN_MS = 5_000;

/** What this process last put at the source for one conversation. */
interface Shown {
  port: TriggerPort;
  state: TriggerState;
  at: number;
  /** False where the source has no such sign: one message of Geniro's stands in for it. */
  native: boolean;
  /** The progress message as it was last written. */
  drawn: string;
  drawnAt: number;
  /** The progress message this process posted, known here before the database has it. */
  posted: string | null;
}

/**
 * What a conversation shows while its chat works: that it works, the agent's
 * own steps, and what became of each of the user's messages. All of it is read
 * anew from the database each time, so a missed event costs nothing, and none
 * of it holds up an answer: it has a chain of its own.
 */
@Injectable()
export class TriggerPresenceService implements OnModuleDestroy {
  private readonly logger = new Logger(TriggerPresenceService.name);
  private readonly work = new KeyedChain();
  /** The conversations whose next look has not begun yet. */
  private readonly due = new Set<string>();
  private readonly timers = new Map<string, NodeJS.Timeout>();
  private readonly shown = new Map<string, Shown>();

  constructor(
    private readonly em: EntityManager,
    private readonly dao: TriggerThreadDao,
    private readonly ports: TriggerPorts,
    private readonly runs: RunDao,
    private readonly items: ItemDao,
    private readonly approvals: ApprovalRegistry,
    private readonly replies: TriggerRepliesService,
  ) {}

  onModuleDestroy(): void {
    for (const timer of this.timers.values()) {
      clearTimeout(timer);
    }
  }

  /** Show what is true now. */
  refresh(threadId: string): void {
    if (this.due.has(threadId)) {
      return;
    }
    this.due.add(threadId);
    void this.work
      .run(threadId, () => {
        this.due.delete(threadId);
        return this.show(threadId);
      })
      .catch((error: unknown) => {
        if (error instanceof TriggerPostError && error.passing) {
          this.refreshIn(threadId, error.retryAfterMs ?? AGAIN_MS);
          return;
        }
        this.warn(error);
      });
  }

  /** The conversation is forgotten: what stands there as work in progress goes, as far as the source still takes it. */
  leave(thread: TriggerThread, messages: readonly TriggerMessage[]): void {
    clearTimeout(this.timers.get(thread.id));
    void this.work.run(thread.id, async () => {
      // A look under way when the conversation was read may have put more there since.
      const shown = this.shown.get(thread.id);
      this.shown.delete(thread.id);
      const port = this.ports.of(thread.source);
      if (port === null) {
        return;
      }
      const state = shown?.state ?? thread.state;
      const progressMessageId =
        thread.progressMessageId ?? shown?.posted ?? null;
      await Promise.allSettled([
        ...(state === 'idle' ? [] : [port.setState(thread, 'idle')]),
        ...(progressMessageId === null
          ? []
          : [port.remove(thread, progressMessageId)]),
        ...messages.map(({ messageId }) =>
          port.mark(thread, messageId, 'seen', false),
        ),
      ]);
    });
  }

  /**
   * The last look before anything goes out: what was read before it can take
   * long enough for somebody else to become the owner.
   */
  private async send<T>(
    { id }: TriggerThread,
    call: () => Promise<T>,
  ): Promise<T> {
    if ((await this.dao.read(id)) === null) {
      throw new TriggerPostError('the conversation is over', true);
    }
    return call();
  }

  private refreshIn(threadId: string, ms: number): void {
    clearTimeout(this.timers.get(threadId));
    this.timers.set(
      threadId,
      setTimeout(() => {
        this.timers.delete(threadId);
        this.refresh(threadId);
      }, ms).unref(),
    );
  }

  private async show(threadId: string): Promise<void> {
    const thread = await this.dao.read(threadId);
    const port = thread === null ? null : this.ports.of(thread.source);
    if (thread === null || port === null) {
      return;
    }
    const state = await this.stateOf(thread);
    await this.showMarks(thread, port, state);
    const shown = await this.showState(thread, port, state);
    await this.showProgress(thread, port, state, shown);
  }

  private async stateOf(thread: TriggerThread): Promise<TriggerState> {
    const { id, runId } = thread;
    // Read before the run: a message on its way to it stands in one of the two.
    const [queued, starting, late] = await Promise.all(
      (['queued', 'starting', 'stale'] as const).map((state) =>
        this.dao.messagesIn(state, id),
      ),
    );
    const run =
      runId === null ? null : await this.runs.getById(runId, this.em.fork());
    if (run !== null && thread.stoppedBy === null) {
      const awaited = await this.replies.isAwaited(thread, run.id);
      if (awaited && this.approvals.listByRun(run.id).length > 0) {
        return 'waiting';
      }
      if (awaited && isWorking(run)) {
        return 'working';
      }
    }
    return queued!.length + starting!.length > 0
      ? 'working'
      : late!.length > 0
        ? 'waiting'
        : 'idle';
  }

  private async showState(
    thread: TriggerThread,
    port: TriggerPort,
    state: TriggerState,
  ): Promise<Shown> {
    const last = this.shown.get(thread.id);
    const before = last?.port === port ? last : null;
    const now = Date.now();
    const stands =
      before === null
        ? state === 'idle' && thread.state === 'idle'
        : before.state === state &&
          (state !== 'working' || now - before.at < RENEW_MS);
    const shown: Shown = stands
      ? (before ?? {
          port,
          state,
          at: now,
          native: true,
          drawn: '',
          drawnAt: 0,
          posted: null,
        })
      : {
          port,
          state,
          at: now,
          native: await this.takesState(thread, port, state),
          drawn: before?.drawn ?? '',
          drawnAt: before?.drawnAt ?? 0,
          posted: before?.posted ?? null,
        };
    this.shown.set(thread.id, shown);
    if (thread.state !== state) {
      await this.dao.change(thread.id, { state });
    }
    if (state === 'working') {
      this.refreshIn(thread.id, RENEW_MS - (now - shown.at));
    }
    return shown;
  }

  private async takesState(
    thread: TriggerThread,
    port: TriggerPort,
    state: TriggerState,
  ): Promise<boolean> {
    try {
      await this.send(thread, () => port.setState(thread, state));
      return true;
    } catch (error) {
      if (error instanceof TriggerPostError && !error.passing) {
        return false;
      }
      throw error;
    }
  }

  /** One message for a turn: posted with its first step, or at once where the source shows no state, and edited after that. */
  private async showProgress(
    thread: TriggerThread,
    port: TriggerPort,
    state: TriggerState,
    shown: Shown,
  ): Promise<void> {
    let { progressMessageId } = thread;
    if (
      progressMessageId !== null &&
      (state === 'idle' || thread.progressFrom !== thread.repliedSeq)
    ) {
      await this.closeProgress(thread, port, shown, progressMessageId);
      progressMessageId = null;
    }
    if (state === 'idle') {
      return;
    }
    const steps = await this.shownSteps(thread, thread.repliedSeq, Infinity);
    if (steps.length === 0 && shown.native) {
      if (progressMessageId !== null) {
        await this.closeProgress(thread, port, shown, progressMessageId);
      }
      return;
    }
    const view: TriggerView = {
      kind: 'progress',
      steps,
      state: shown.native ? null : state,
      stopId: shown.native ? null : thread.id,
    };
    const drawn = JSON.stringify(view);
    if (drawn === shown.drawn) {
      return;
    }
    const wait = shown.drawnAt + PROGRESS_EVERY_MS - Date.now();
    if (wait > 0) {
      this.refreshIn(thread.id, wait);
      return;
    }
    if (progressMessageId === null) {
      const { messageId } = await this.send(thread, () =>
        port.post(thread, view),
      );
      shown.posted = messageId;
      await this.dao.change(thread.id, {
        progressMessageId: messageId,
        progressFrom: thread.repliedSeq,
      });
    } else {
      const standing = progressMessageId;
      await this.send(thread, () => port.update(thread, standing, view));
    }
    shown.drawn = drawn;
    shown.drawnAt = Date.now();
  }

  /** The turn is over: its steps stay as they ended, a message that only said it works goes. */
  private async closeProgress(
    thread: TriggerThread,
    port: TriggerPort,
    shown: Shown,
    messageId: string,
  ): Promise<void> {
    const { progressFrom, repliedSeq } = thread;
    const steps = await this.shownSteps(
      thread,
      progressFrom,
      repliedSeq > progressFrom ? repliedSeq : Infinity,
    );
    try {
      await this.send(thread, () =>
        steps.length === 0
          ? port.remove(thread, messageId)
          : port.update(thread, messageId, {
              kind: 'progress',
              steps: steps.map((step) =>
                step.state === 'current' ? { ...step, state: 'open' } : step,
              ),
              state: null,
              stopId: null,
            }),
      );
    } catch (error) {
      if (error instanceof TriggerPostError && error.passing) {
        throw error;
      }
      this.warn(error);
    }
    shown.drawn = '';
    shown.posted = null;
    await this.dao.change(thread.id, { progressMessageId: null });
  }

  /** The steps the source may see: none of a turn the user wrote to in Geniro as well. */
  private async shownSteps(
    thread: TriggerThread,
    after: number,
    through: number,
  ): Promise<ProgressStep[]> {
    const steps = await this.stepsOf(thread, after, through);
    // Asked after the steps were read, so none written for a later message of the user's in Geniro is among them.
    return thread.runId !== null &&
      steps.length > 0 &&
      (await this.replies.isAskedHere(thread, thread.runId, after, through))
      ? steps
      : [];
  }

  /**
   * The lead's own list as it moved between two rows, without what was done
   * before them; empty when it did not move. A step carried over keeps the name
   * an earlier turn gave it, so none named up to the last private one is here.
   */
  private async stepsOf(
    { runId, privateSeq }: TriggerThread,
    after: number,
    through: number,
  ): Promise<ProgressStep[]> {
    if (runId === null) {
      return [];
    }
    const rows = (
      await everyRow(
        this.items,
        this.em.fork(),
        [{ runId, kind: 'task_list' }],
        -1,
      )
    )
      .filter(({ seq }) => seq <= through)
      .map(({ seq, payload }) => ({
        seq,
        memberId: null,
        payload: parseJsonColumn(payload),
      }));
    if ((rows.at(-1)?.seq ?? -1) <= after) {
      return [];
    }
    const listAt = (seq: number) =>
      foldTaskLists(rows.filter((row) => row.seq <= seq))[0]?.tasks ?? [];
    const doneBefore = new Set(
      listAt(after)
        .filter(({ status }) => status === 'completed')
        .map(({ id, title }) => JSON.stringify([id, title])),
    );
    const unshown = new Set(
      rows
        .filter(({ seq }) => seq <= privateSeq)
        .flatMap(({ payload }) => readTaskAnnouncement(payload)?.tasks ?? [])
        .map(({ title }) => title),
    );
    return listAt(Infinity).flatMap(({ id, title, status }) =>
      title === null ||
      unshown.has(title) ||
      (status === 'completed' && doneBefore.has(JSON.stringify([id, title])))
        ? []
        : [
            {
              title,
              state:
                status === 'completed'
                  ? 'done'
                  : status === 'in_progress'
                    ? 'current'
                    : 'open',
            },
          ],
    );
  }

  private async showMarks(
    thread: TriggerThread,
    port: TriggerPort,
    state: TriggerState,
  ): Promise<void> {
    const messages = await this.dao.markable(thread.id);
    let taken: Set<string> | null = null;
    for (const message of messages) {
      if (message.state === 'queued' || message.state === 'starting') {
        await this.markAs(thread, port, message, 'seen');
        continue;
      }
      const row =
        thread.runId === null || message.state !== 'delivered'
          ? null
          : await this.items.userMessageByClientId(thread.runId, message.id);
      if (
        state === 'idle' ||
        message.state !== 'delivered' ||
        (row?.seq ?? 0) <= thread.repliedSeq
      ) {
        await this.markAs(thread, port, message, 'none');
        continue;
      }
      taken ??= await this.takenIn(thread);
      const deliveryId = asString(
        asRecord(parseJsonColumn(row?.payload ?? null))?.deliveryId,
      );
      await this.markAs(
        thread,
        port,
        message,
        deliveryId !== null && taken.has(deliveryId) ? 'read' : 'seen',
      );
    }
  }

  /** What the agent at work said it has read since the last turn told, by delivery. */
  private async takenIn({
    runId,
    repliedSeq,
  }: TriggerThread): Promise<Set<string>> {
    const rows = await everyRow(
      this.items,
      this.em.fork(),
      [{ runId: runId!, kind: 'message_read' }],
      repliedSeq,
    );
    return new Set(
      rows.flatMap(
        ({ payload }) =>
          asString(asRecord(parseJsonColumn(payload))?.deliveryId) ?? [],
      ),
    );
  }

  /** A mark is a courtesy: one the source refuses is not tried again. */
  private async markAs(
    thread: TriggerThread,
    port: TriggerPort,
    { id, messageId, mark: stands }: TriggerMessage,
    mark: TriggerMark | 'none',
  ): Promise<void> {
    if (stands === mark) {
      return;
    }
    let kept = mark;
    try {
      if (mark !== 'none') {
        await this.send(thread, () => port.mark(thread, messageId, mark, true));
      }
      if (stands === 'seen') {
        await this.send(thread, () =>
          port.mark(thread, messageId, 'seen', false),
        );
      }
    } catch (error) {
      if (error instanceof TriggerPostError && error.passing) {
        throw error;
      }
      this.warn(error);
      kept = 'none';
    }
    await this.dao.setMark(id, kept);
  }

  private warn(error: unknown): void {
    this.logger.warn(
      `the state of a conversation was not shown: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}
