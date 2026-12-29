import { randomUUID } from 'node:crypto';

import { EntityManager } from '@mikro-orm/sqlite';
import {
  Injectable,
  Logger,
  type OnModuleInit,
  Optional,
} from '@nestjs/common';

import { Goal } from '../../runs/entity/goal.entity';
import { GoalCheck } from '../../runs/entity/goal-check.entity';
import {
  ACTION_OUTPUT_TAIL_MAX,
  type CodeStamp,
  type CodeStampNote,
  GOAL_CHECK_TOUCHED_MAX,
  type GoalActor,
  type GoalAsker,
  type GoalChangeCardInput,
  type GoalCheckApprover,
  type GoalCheckCardInput,
  type GoalCheckDraft,
  type GoalCheckKind,
  type GoalCheckProof,
  type GoalCheckSpec,
  type GoalClosedBy,
  type GoalClosingStatus,
  type GoalDraft,
  type GoalEventRow,
  type GoalPatch,
  type GoalRefusalCode,
  GOALS_PER_RUN,
  type GoalSeen,
  type GoalShown,
  type GoalsWriteOutcome,
  HOST_GOAL_CHANGE_CARD,
  HOST_GOAL_CHECK_CARD,
  type RunGoal,
  type RunGoalCheckOutput,
  SINGLE_AGENT_NODE,
} from '../chat.types';
import { GoalDao } from '../dao/goal.dao';
import { GoalCheckDao } from '../dao/goal-check.dao';
import { RunDao } from '../dao/run.dao';
import {
  asksBeforeChange,
  checkApprovalKey,
  checkHolds,
  checkKind,
  isAllowedByUser,
  isApproved,
  isChecking,
  isProven,
  readAsker,
  readGoalChange,
  readShown,
  readStamp,
  sameCommand,
  type StoredGoalChange,
  userDecides,
} from '../utils/goal-check-rules';
import {
  changeCardInput,
  goalIdOf,
  goalToWire,
  specOf,
} from '../utils/goal-wire';
import { KeyedChain } from '../utils/keyed-chain';
import {
  readThreadOutcome,
  threadOutcomeOf,
  writeRunGoals,
} from '../utils/run-goals';
import { librarySlugOf } from '../utils/run-kind';
import { AgentEventBus } from './agent-events.bus';
import { RunNoticeWriter } from './run-notice.writer';

/** What a goals write leaves for the check runner and the cards to do. */
export interface GoalsEffects {
  runId: string;
  /** Goals (by row id) whose check may no longer run: replaced, taken off, or its goal closed. */
  droppedChecks: string[];
  /** A card was asked for, lost a command, or is about a goal that moved on. */
  cardsChanged: boolean;
}

/** A card a run's goals stand on: what it is drawn from, and who hears the answer. */
export interface StandingGoalCard {
  requestId: string;
  toolName: typeof HOST_GOAL_CHECK_CARD | typeof HOST_GOAL_CHANGE_CARD;
  input: GoalCheckCardInput | GoalChangeCardInput;
  asker: GoalAsker | null;
}

/** A check the runner may start: everything it needs, read when it was asked for. */
export interface CheckTicket {
  goalId: string;
  id: string;
  command: string;
  folder: string;
  timeoutMinutes: number;
  /** The member whose CLI the command answers to; null for a chat's own agent, or where the user set it. */
  memberId: string | null;
  /** `GoalCheck.attempt`: this run and no other. */
  attempt: string;
  /** The conversation that asked for it, or null for the user's own run. */
  asker: GoalAsker | null;
}

/** Whether a queued check may start: `held` waits on the user's card instead, `gone` is no longer asked for. */
export type CheckStart =
  { kind: 'started' | 'gone' } | { kind: 'held'; goal: RunGoal };

/** How one run of a check ended, as the runner measured it. */
export type CheckOutcome =
  | {
      /** `moved`: it passed, but the code changed while it ran. */
      kind: 'passed' | 'moved';
      stamp: CodeStamp | null;
      stampNote: CodeStampNote | null;
      touched: string[];
      output: string;
    }
  | {
      kind: 'failed' | 'timed_out';
      exitCode: number | null;
      stamp: CodeStamp | null;
      stampNote: CodeStampNote | null;
      touched: string[];
      output: string;
    }
  | { kind: 'could_not_start'; output: string }
  | { kind: 'stopped' }
  | { kind: 'interrupted' };

/** What the code was, or why it could not be read. */
export interface CodeRead {
  stamp: CodeStamp | null;
  note: CodeStampNote | null;
}

/** What came of an agent's `complete achieved` on a goal with a check. */
export type CheckAsk =
  | { status: 'closed'; outcome: GoalsWriteOutcome }
  | { status: 'waiting'; goal: RunGoal }
  | { status: 'checking'; goal: RunGoal; ticket: CheckTicket | null }
  | { status: 'delivered'; goal: RunGoal };

interface GoalsWrite {
  goals: Goal[];
  em: EntityManager;
  run: { id: string; teamId: string | null };
  checkOf: (goal: Goal) => GoalCheck | undefined;
  /** Every command and folder the user allowed in this run, so one asks once. */
  allowedKeys: ReadonlySet<string>;
  effects: GoalsEffects;
  notes: GoalEventRow[];
  putCheck: (goal: Goal, draft: GoalCheckDraft, actor: GoalActor) => void;
  dropCheck: (goal: Goal) => void;
  /** The one permission card this run's commands stand on, new when none does. */
  permissionCard: () => string;
}

/**
 * A run's goals: what its task is meant to achieve, recorded at the start by
 * the `goals` tool or by the user, and each closed with the evidence of how it
 * ended. `run_goals` is the record and outlives the run, `goal_checks` the
 * command that proves a goal and goes with it; after every write the run's
 * `goals` column is rewritten for its wire projection and the whole list is
 * announced on `run_status`.
 *
 * The one writer of both tables. Writes of one run are serialized, so a goal's
 * number is one past the run's highest and the per-run cap holds under racing
 * writers; no command runs inside a write. A goal with a check is achieved only
 * by a check that passed or by the user.
 */
@Injectable()
export class GoalsService implements OnModuleInit {
  private readonly logger = new Logger(GoalsService.name);
  private readonly writes = new KeyedChain();
  private readonly effectListeners = new Set<(effects: GoalsEffects) => void>();

  constructor(
    private readonly em: EntityManager,
    private readonly runDao: RunDao,
    private readonly goalDao: GoalDao,
    private readonly bus: AgentEventBus,
    /** Absent in the specs of goals with no check. */
    @Optional() private readonly checkDao?: GoalCheckDao,
    @Optional() private readonly notices?: RunNoticeWriter,
  ) {}

  onModuleInit(): void {
    this.bus.allDeleted().subscribe((runId) => {
      this.writes.forget(runId);
    });
  }

  onEffects(listener: (effects: GoalsEffects) => void): () => void {
    this.effectListeners.add(listener);
    return () => {
      this.effectListeners.delete(listener);
    };
  }

  async list(runId: string): Promise<RunGoal[] | null> {
    const em = this.em.fork();
    if ((await this.runDao.getById(runId, em)) === null) {
      return null;
    }
    return this.read(runId, em);
  }

  async isTeamRun(runId: string): Promise<boolean> {
    const run = await this.runDao.getById(runId, this.em.fork());
    return run !== null && run.teamId !== null;
  }

  /** The run's list once every write already asked for is in. */
  settledList(runId: string): Promise<RunGoal[]> {
    return this.writes.run(runId, () => this.read(runId, this.em.fork()));
  }

  /** The end of what a goal's last check printed; null when the goal has no check. */
  async checkOutput(
    runId: string,
    id: string,
  ): Promise<RunGoalCheckOutput | null> {
    const em = this.em.fork();
    const goal = find(await this.goalDao.listByRun(runId, em), id);
    const check =
      goal === null ? undefined : (await this.checksOf(runId, em)).get(goal.id);
    return check === undefined
      ? null
      : {
          output: check.output ?? '',
          truncated: (check.output?.length ?? 0) >= ACTION_OUTPUT_TAIL_MAX,
        };
  }

  /** The rows a run's checks are, for the runner, the proofs and the cards. */
  async checkRows(runId: string): Promise<{ goal: Goal; check: GoalCheck }[]> {
    const em = this.em.fork();
    const checks = await this.checksOf(runId, em);
    return (await this.goalDao.listByRun(runId, em)).flatMap((goal) => {
      const check = checks.get(goal.id);
      return check === undefined ? [] : [{ goal, check }];
    });
  }

  /** The cards this run's goals stand on now, each with all it asks. */
  async cards(runId: string): Promise<StandingGoalCard[]> {
    const em = this.em.fork();
    const checks = await this.checksOf(runId, em);
    const cards = new Map<string, StandingGoalCard>();
    for (const goal of await this.goalDao.listByRun(runId, em)) {
      const check = checks.get(goal.id);
      const requestId = check?.cardRequestId ?? null;
      if (check !== undefined && requestId !== null) {
        const card = cards.get(requestId) ?? {
          requestId,
          toolName: HOST_GOAL_CHECK_CARD,
          input: { commands: [] } satisfies GoalCheckCardInput,
          asker: readAsker(check.askedBy),
        };
        (card.input as GoalCheckCardInput).commands.push({
          goalId: goalIdOf(goal.number),
          goalText: goal.text,
          command: check.command,
          folder: check.folder,
          timeoutMinutes: check.timeoutMinutes,
        });
        cards.set(requestId, card);
      }
      const change = readGoalChange(goal.pendingChange);
      if (change !== null) {
        cards.set(change.cardRequestId, {
          requestId: change.cardRequestId,
          toolName: HOST_GOAL_CHANGE_CARD,
          input: changeCardInput(goal, check, change),
          asker: change.askedBy,
        });
      }
    }
    return [...cards.values()];
  }

  /** The runs whose goals stand on a card. */
  async runsWithCards(): Promise<string[]> {
    const em = this.em.fork();
    return [
      ...new Set([
        ...((await this.checkDao?.runIdsOnCards(em)) ?? []),
        ...(await this.goalDao.runIdsWithPendingChange(em)),
      ]),
    ];
  }

  /** The ids of {@link cards}, which a boot or a new turn must not write off. */
  async standingCardIds(runId: string): Promise<string[]> {
    return (await this.cards(runId)).map((card) => card.requestId);
  }

  /**
   * Replace the agents' open goals with these; closed goals stay, and so does
   * every goal the user wrote or may have (`keptForUser`), every protected one
   * and every one being checked: a draft in the same words is that goal, and
   * its new check is asked for as `update` asks. A draft in the words of an
   * agent's own goal with the same check is that goal too, also once it is
   * achieved: it keeps its result, and no second one opens beside it.
   */
  set(
    runId: string,
    actor: GoalActor,
    drafts: readonly GoalDraft[],
  ): Promise<GoalsWriteOutcome> {
    return this.write(runId, async (write) => {
      const { goals, em, run, checkOf } = write;
      const open = goals.filter((goal) => goal.status === 'open');
      const achieved = goals.filter((goal) => goal.status === 'achieved');
      const stays = (goal: Goal): boolean =>
        keptForUser(goal) ||
        asksBeforeChange(goal, checkOf(goal)) ||
        isChecking(checkOf(goal));
      const sameGoal = (draft: GoalDraft): Goal | undefined =>
        open.find(
          (goal) =>
            goal.text === draft.text &&
            (stays(goal) || sameCheck(checkOf(goal), draft)),
        ) ??
        achieved.find(
          (goal) => goal.text === draft.text && sameCheck(checkOf(goal), draft),
        );
      const adopted = new Set(drafts.map(sameGoal));
      const replaced = open.filter(
        (goal) => !stays(goal) && !adopted.has(goal),
      );
      const fresh = drafts.filter((draft) => sameGoal(draft) === undefined);
      if (goals.length - replaced.length + fresh.length > GOALS_PER_RUN) {
        return tooMany();
      }
      const removedAt = new Date();
      for (const goal of replaced) {
        goal.deletedAt = removedAt;
      }
      noteChange(write, actor, 'goal_removed', replaced, 'replaced');
      let number = (await this.goalDao.highestNumber(run.id, em)) + 1;
      const asked: Goal[] = [];
      const declined: { id: string; reason: string }[] = [];
      const saved = drafts.map((draft) => {
        const goal = sameGoal(draft);
        if (goal === undefined) {
          return this.newGoal(write, actor, draft, number++);
        }
        const check = checkOf(goal);
        if (
          goal.status === 'open' &&
          draft.check !== undefined &&
          (check === undefined || !sameSpec(check, draft.check))
        ) {
          const answer = this.changeGoal(write, actor, goal, {
            check: draft.check,
          });
          if (answer === 'asked') {
            asked.push(goal);
          } else if (answer !== 'done') {
            declined.push({ id: goalIdOf(goal.number), reason: answer.reason });
          }
        }
        return goal;
      });
      return {
        changed: saved,
        kept: open.filter((goal) => stays(goal) && !saved.includes(goal)),
        ...(asked.length === 0 ? {} : { asked }),
        ...(declined.length === 0 ? {} : { declined }),
      };
    });
  }

  add(
    runId: string,
    actor: GoalActor,
    drafts: readonly GoalDraft[],
  ): Promise<GoalsWriteOutcome> {
    return this.write(runId, async (write) => {
      if (write.goals.length + drafts.length > GOALS_PER_RUN) {
        return tooMany();
      }
      let number =
        (await this.goalDao.highestNumber(write.run.id, write.em)) + 1;
      return drafts.map((draft) => this.newGoal(write, actor, draft, number++));
    });
  }

  update(
    runId: string,
    actor: GoalActor,
    id: string,
    asked: string | GoalPatch,
  ): Promise<GoalsWriteOutcome> {
    const patch = typeof asked === 'string' ? { text: asked } : asked;
    return this.write(runId, async (write) => {
      const goal = find(write.goals, id);
      if (goal === null) {
        return notFound(id);
      }
      if (actor.kind === 'agent' && goal.status !== 'open') {
        return refuse(
          'GOAL_CLOSED',
          `${id} is already closed (${goal.status}); its wording stays as it was closed — reopen it first`,
        );
      }
      const answer = this.changeGoal(write, actor, goal, patch);
      if (answer === 'asked') {
        return { changed: [], kept: [], asked: [goal] };
      }
      return answer === 'done' ? [goal] : answer;
    });
  }

  /** Take an open goal off the list, as if it was never set. */
  remove(
    runId: string,
    actor: GoalActor,
    id: string,
    reason?: string,
  ): Promise<GoalsWriteOutcome> {
    return this.write(runId, async (write) => {
      const goal = find(write.goals, id);
      if (goal === null) {
        return notFound(id);
      }
      if (goal.status !== 'open') {
        return refuse(
          'GOAL_CLOSED',
          `${id} is already closed (${goal.status}) — a closed goal stays on the record; reopen it first`,
        );
      }
      const held = this.holdAgentChange(write, actor, goal, {
        kind: 'remove',
        ...(reason === undefined ? {} : { reason }),
      });
      if (held !== null) {
        return held === 'asked'
          ? { changed: [], kept: [], asked: [goal] }
          : held;
      }
      noteChange(write, actor, 'goal_removed', [goal], 'removed');
      goal.deletedAt = new Date();
      return [];
    });
  }

  /**
   * Close a goal on the word of who closes it. An agent's `achieved` of a goal
   * with a check never comes here: {@link askForCheck} runs the check instead,
   * or {@link show} puts it before the user. The user's `achieved` of a goal only
   * they confirm is for what they have `seen`, and for nothing else.
   */
  close(
    runId: string,
    actor: GoalActor,
    id: string,
    status: GoalClosingStatus,
    evidence: string,
    seen: GoalSeen | null = null,
  ): Promise<GoalsWriteOutcome> {
    return this.write(runId, async (write) => {
      const goal = find(write.goals, id);
      if (goal === null) {
        return notFound(id);
      }
      if (goal.status !== 'open') {
        return closedAlready(goal, status);
      }
      const check = write.checkOf(goal);
      if (
        actor.kind === 'user' &&
        status === 'achieved' &&
        (seen !== null || userDecides(check)) &&
        !isAsSeen(goal, check, seen)
      ) {
        return refuse(
          'GOAL_SHOWN_CHANGED',
          'This goal has changed since. Look at it again, then confirm it.',
        );
      }
      if (actor.kind === 'agent') {
        if (isChecking(check)) {
          return stillChecking(id);
        }
        if (status === 'achieved' && check !== undefined) {
          return userDecides(check)
            ? onlyTheUser(id)
            : refuse(
                'GOAL_CHECKING',
                `${id} is closed by its check, not by your word`,
              );
        }
        if (status === 'dropped') {
          const held = this.holdAgentChange(write, actor, goal, {
            kind: 'drop',
            reason: evidence,
          });
          if (held !== null) {
            return held === 'asked'
              ? { changed: [], kept: [], asked: [goal] }
              : held;
          }
          noteChange(write, actor, 'goal_dropped', [goal], 'dropped', evidence);
        }
      }
      closeGoal(goal, status, evidence, actor.kind);
      goal.memberId = memberOf(actor);
      return [goal];
    });
  }

  reopen(
    runId: string,
    actor: GoalActor,
    id: string,
  ): Promise<GoalsWriteOutcome> {
    return this.write(runId, async (write) => {
      const goal = find(write.goals, id);
      if (goal === null) {
        return notFound(id);
      }
      if (goal.status === 'open') {
        return refuse('GOAL_OPEN', `${id} is open already`);
      }
      const check = write.checkOf(goal);
      if (actor.kind === 'agent' && isChecking(check)) {
        return stillChecking(id);
      }
      noteChange(write, actor, 'goal_reopened', [goal], 'reopened');
      openGoal(goal);
      if (
        check !== undefined &&
        (actor.kind === 'agent' || !userDecides(check))
      ) {
        forgetResult(check);
      }
      goal.memberId = memberOf(actor);
      return [goal];
    });
  }

  /**
   * An agent puts a goal only the user confirms before them. The goal stays
   * open: `shown` is what a confirming press must name. The same again is no
   * news.
   */
  show(
    runId: string,
    id: string,
    kind: GoalCheckKind,
    shown: GoalShown,
    code: CodeRead | null,
  ): Promise<GoalsWriteOutcome> {
    return this.write(runId, async (write) => {
      const goal = find(write.goals, id);
      if (goal === null) {
        return notFound(id);
      }
      const check = write.checkOf(goal);
      if (check === undefined || checkKind(check) !== kind) {
        return refuse(
          'GOAL_CHECK_CHANGED',
          `${id} is proven another way now — read goals list, then complete it again`,
        );
      }
      if (goal.status !== 'open') {
        return closedAlready(goal, 'achieved');
      }
      if (readShown(check.shown)?.id === shown.id) {
        return {
          unchanged: `${id} already waits for the user with exactly this`,
        };
      }
      check.shown = JSON.stringify(shown);
      stampDecision(check, code);
      write.notes.push({
        kind: 'confirm_asked',
        goalIds: [goalIdOf(goal.number)],
        title: 'Needs your confirmation',
        detail: goal.text,
      });
      return [goal];
    });
  }

  /** The code as the user confirmed a goal nobody had shown them anything for. */
  async stampConfirmed(
    runId: string,
    id: string,
    code: CodeRead,
  ): Promise<void> {
    await this.write(runId, async (write) => {
      const goal = find(write.goals, id);
      const check = goal === null ? undefined : write.checkOf(goal);
      if (
        goal?.closedBy !== 'user' ||
        goal.status !== 'achieved' ||
        check === undefined ||
        !userDecides(check) ||
        check.shown !== null ||
        check.stamp !== null
      ) {
        return { unchanged: '' };
      }
      stampDecision(check, code);
      return [];
    });
  }

  /**
   * An agent says a goal with a check is met: what its check must do about it.
   * `closed` answers at once (no check, already proven, a passed result that was
   * not told yet on code that still holds); `waiting` stands on the user's
   * permission; `checking` names the run to start, or none when one is out.
   */
  async askForCheck(
    runId: string,
    actor: Extract<GoalActor, { kind: 'agent' }>,
    id: string,
    evidence: string,
  ): Promise<CheckAsk> {
    let ask: CheckAsk | null = null;
    const outcome = await this.write(runId, async (write) => {
      const goal = find(write.goals, id);
      if (goal === null) {
        return notFound(id);
      }
      const check = write.checkOf(goal);
      if (
        userDecides(check) &&
        goal.closedBy !== 'user' &&
        (goal.status === 'open' || goal.status === 'achieved')
      ) {
        return onlyTheUser(id);
      }
      if (
        check === undefined ||
        goal.closedBy === 'user' ||
        (goal.status !== 'open' && goal.status !== 'achieved') ||
        (goal.status === 'achieved' && checkHolds(check))
      ) {
        if (goal.status !== 'open') {
          return closedAlready(goal, 'achieved');
        }
        closeGoal(goal, 'achieved', evidence, 'agent');
        goal.memberId = memberOf(actor);
        return [goal];
      }
      if (
        goal.status === 'open' &&
        check.pendingEvidence !== null &&
        check.activity === 'none' &&
        check.lastAttempt === null &&
        checkHolds(check)
      ) {
        closeGoal(goal, 'achieved', evidence, 'geniro');
        goal.memberId = memberOf(actor);
        forgetAsk(check);
        ask = { status: 'delivered', goal: goalToWire(goal, check) };
        return [goal];
      }
      check.pendingEvidence = evidence;
      check.askedBy = JSON.stringify(actor.asker ?? null);
      if (!isApproved(check)) {
        if (check.cardRequestId === null) {
          check.activity = 'waiting_approval';
          check.cardRequestId = write.permissionCard();
        }
        ask = { status: 'waiting', goal: goalToWire(goal, check) };
        return [goal];
      }
      const ticket = isChecking(check) ? null : queueCheck(goal, check);
      ask = { status: 'checking', goal: goalToWire(goal, check), ticket };
      return [goal];
    });
    return ask ?? { status: 'closed', outcome };
  }

  /** Queue a goal's check for the user, whose press allows exactly the command they were `shown`. */
  async queueForUser(
    runId: string,
    id: string,
    shown: Pick<GoalCheckSpec, 'command' | 'folder'>,
  ): Promise<{ outcome: GoalsWriteOutcome; ticket: CheckTicket | null }> {
    let ticket: CheckTicket | null = null;
    const outcome = await this.write(runId, async (write) => {
      const goal = find(write.goals, id);
      if (goal === null) {
        return notFound(id);
      }
      const check = write.checkOf(goal);
      if (check === undefined || userDecides(check)) {
        return noCheck(id);
      }
      if (!sameCommand(check, shown)) {
        return {
          code: 'GOAL_CHECK_CHANGED',
          reason:
            'This goal has another check now. Look at its command, then run it.',
        };
      }
      if (isChecking(check)) {
        return { unchanged: `${id} is being checked already` };
      }
      leaveCard(check, write.effects);
      approve(check, 'user');
      ticket = queueCheck(goal, check);
      return [goal];
    });
    return { outcome, ticket };
  }

  /**
   * The user's answer on a permission card, for the commands it `shown` them.
   * Allowed, those may run, and the ones an agent already waits on are queued;
   * denied, the checks come off. A command that joined the card or changed
   * since is asked for on a new one.
   */
  async answerCheckCard(
    runId: string,
    requestId: string,
    shown: GoalCheckCardInput['commands'],
    allow: boolean,
  ): Promise<{ tickets: CheckTicket[]; goals: RunGoal[] }> {
    const tickets: CheckTicket[] = [];
    const answered: RunGoal[] = [];
    await this.write(runId, async (write) => {
      const changed: Goal[] = [];
      const unseen = randomUUID();
      for (const goal of write.goals) {
        const check = write.checkOf(goal);
        if (check === undefined || check.cardRequestId !== requestId) {
          continue;
        }
        const id = goalIdOf(goal.number);
        if (
          !shown.some(
            (asked) =>
              asked.goalId === id &&
              asked.goalText === goal.text &&
              sameSpec(check, asked),
          )
        ) {
          check.cardRequestId = unseen;
          write.effects.cardsChanged = true;
          continue;
        }
        check.cardRequestId = null;
        check.activity = 'none';
        if (allow) {
          approve(check, 'user');
          if (check.pendingEvidence !== null) {
            tickets.push(queueCheck(goal, check));
          }
        } else {
          write.dropCheck(goal);
        }
        changed.push(goal);
        answered.push(goalToWire(goal, allow ? check : undefined));
      }
      return changed;
    });
    return { tickets, goals: answered };
  }

  /**
   * The user's answer on a change card. Accepted, exactly what it showed is
   * applied, its command allowed; null when the goal is no longer as shown.
   */
  async answerChangeCard(
    runId: string,
    requestId: string,
    allow: boolean,
  ): Promise<{ goal: RunGoal; change: StoredGoalChange } | null> {
    let answered: { goal: RunGoal; change: StoredGoalChange } | null = null;
    await this.write(runId, async (write) => {
      const goal = write.goals.find(
        (entry) =>
          readGoalChange(entry.pendingChange)?.cardRequestId === requestId,
      );
      const change = readGoalChange(goal?.pendingChange ?? null);
      if (goal === undefined || change === null) {
        return [];
      }
      const stands = basisHolds(change, goal, write.checkOf(goal));
      goal.pendingChange = null;
      if (allow && stands) {
        this.applyChange(write, goal, change);
      }
      if (stands) {
        answered = { goal: goalToWire(goal, write.checkOf(goal)), change };
      }
      return goal.deletedAt === null || goal.deletedAt === undefined
        ? [goal]
        : [];
    });
    return answered;
  }

  /** A card that could not be put up holds nothing: its goals go back as they were. */
  async dropCard(runId: string, requestId: string): Promise<void> {
    await this.write(runId, async (write) => {
      for (const goal of write.goals) {
        const check = write.checkOf(goal);
        if (check?.cardRequestId === requestId) {
          check.cardRequestId = null;
          check.activity = 'none';
          forgetAsk(check);
        }
        if (readGoalChange(goal.pendingChange)?.cardRequestId === requestId) {
          goal.pendingChange = null;
        }
      }
      return [];
    });
  }

  /** Put the commands of a permission card on a new one: what it asks changed. */
  async moveCard(runId: string, from: string): Promise<void> {
    const requestId = randomUUID();
    await this.write(runId, async (write) => {
      for (const goal of write.goals) {
        const check = write.checkOf(goal);
        if (check?.cardRequestId === from) {
          check.cardRequestId = requestId;
        }
      }
      return [];
    });
  }

  /**
   * The check is about to run, if it is still the one that was queued. Without
   * the user's own word the turn's rules must let it run `now`; where they no
   * longer do, it waits on the user's card.
   */
  async startCheck(
    runId: string,
    ticket: CheckTicket,
    now: boolean,
  ): Promise<CheckStart> {
    let start: CheckStart = { kind: 'gone' };
    await this.write(runId, async (write) => {
      const goal = write.goals.find((entry) => entry.id === ticket.goalId);
      const check = goal === undefined ? undefined : write.checkOf(goal);
      if (
        goal === undefined ||
        check?.activity !== 'queued' ||
        check.attempt !== ticket.attempt ||
        !isApproved(check)
      ) {
        return [];
      }
      if (!now && !isAllowedByUser(check)) {
        check.approvedKey = null;
        check.approvedBy = null;
        check.attempt = null;
        check.activity = 'waiting_approval';
        check.cardRequestId = write.permissionCard();
        start = { kind: 'held', goal: goalToWire(goal, check) };
        return [goal];
      }
      check.activity = 'running';
      check.startedAt = new Date();
      start = { kind: 'started' };
      return [];
    });
    return start;
  }

  /**
   * Record how one run of a check ended, unless the goal let go of that run
   * meanwhile. One an agent asked for and no longer waits on
   * (`inline` false) keeps its goal open until the agent is told, and answers
   * who that is as `owed`.
   */
  async recordCheck(
    runId: string,
    ticket: CheckTicket,
    outcome: CheckOutcome,
    inline: boolean,
  ): Promise<{ goal: RunGoal; owed: GoalAsker | null } | null> {
    let recorded: { goal: RunGoal; owed: GoalAsker | null } | null = null;
    await this.write(runId, async (write) => {
      const goal = write.goals.find((entry) => entry.id === ticket.goalId);
      const check = goal === undefined ? undefined : write.checkOf(goal);
      if (
        goal === undefined ||
        check === undefined ||
        !isChecking(check) ||
        check.attempt !== ticket.attempt
      ) {
        return [];
      }
      check.activity = 'none';
      check.attempt = null;
      if (outcome.kind === 'stopped' || outcome.kind === 'interrupted') {
        check.lastAttempt = outcome.kind;
        forgetAsk(check);
        recorded = { goal: goalToWire(goal, check), owed: null };
        return [goal];
      }
      const later = check.pendingEvidence !== null && !inline;
      const answered = (): Goal[] => {
        const owed = later ? readAsker(check.askedBy) : null;
        if (!later) {
          forgetAsk(check);
        }
        recorded = { goal: goalToWire(goal, check), owed };
        return [goal];
      };
      check.output = outcome.output;
      check.touched =
        'touched' in outcome && outcome.touched.length > 0
          ? JSON.stringify(outcome.touched.slice(0, GOAL_CHECK_TOUCHED_MAX))
          : null;
      const note = (kind: 'check_passed' | 'check_failed', how?: string) =>
        write.notes.push({
          kind,
          goalIds: [goalIdOf(goal.number)],
          title: kind === 'check_passed' ? 'Check passed' : 'Check failed',
          detail: how === undefined ? goal.text : `${goal.text} · ${how}`,
        });
      if (
        outcome.kind === 'could_not_start' ||
        (outcome.kind === 'moved' && !check.neverStale)
      ) {
        check.lastAttempt = outcome.kind;
        return answered();
      }
      check.lastAttempt = null;
      check.finishedAt = new Date();
      check.stamp =
        outcome.stamp === null ? null : JSON.stringify(outcome.stamp);
      check.stampNote = outcome.stampNote;
      if (!('exitCode' in outcome)) {
        check.result = 'passed';
        check.exitCode = 0;
        check.proof = outcome.stamp === null ? 'unidentified' : 'current';
        note('check_passed');
        if (goal.status === 'open' && !later) {
          closeGoal(
            goal,
            'achieved',
            check.pendingEvidence ?? checkEvidence(check),
            'geniro',
          );
        }
      } else {
        check.result = outcome.kind;
        check.exitCode = outcome.exitCode;
        check.proof = 'none';
        goal.checkFailedAt ??= check.finishedAt;
        note(
          'check_failed',
          outcome.kind === 'timed_out'
            ? `stopped after ${check.timeoutMinutes} min`
            : outcome.exitCode === null
              ? 'ended by a signal'
              : `exit ${outcome.exitCode}`,
        );
        if (goal.status === 'achieved' && goal.closedBy !== 'user') {
          openGoal(goal);
        }
      }
      return answered();
    });
    return recorded;
  }

  /** The agent now hears how these checks ended: one that passed closes its goal. */
  async deliverChecks(
    runId: string,
    goalIds: ReadonlySet<string>,
  ): Promise<void> {
    await this.write(runId, async (write) => {
      const closed: Goal[] = [];
      for (const goal of write.goals) {
        const check = write.checkOf(goal);
        if (
          !goalIds.has(goal.id) ||
          check === undefined ||
          check.activity !== 'none' ||
          check.pendingEvidence === null
        ) {
          continue;
        }
        if (
          goal.status === 'open' &&
          check.result === 'passed' &&
          check.lastAttempt === null
        ) {
          closeGoal(goal, 'achieved', check.pendingEvidence, 'geniro');
          goal.memberId = memberIdOf(
            readAsker(check.askedBy)?.memberId ?? null,
          );
          closed.push(goal);
        }
        forgetAsk(check);
      }
      return closed;
    });
  }

  /**
   * What the code is now, for the checks of one folder: their proof follows
   * it. An unread code leaves the proof as it was and says why.
   */
  async compareChecks(
    runId: string,
    read: ReadonlyMap<string, CodeRead>,
    /** When each goal's check had finished as the code was read: a later run is not judged by it. */
    finishedAt: ReadonlyMap<string, number | null>,
    turnEnd: boolean,
  ): Promise<void> {
    await this.write(runId, async (write) => {
      const stale: Goal[] = [];
      let changed = false;
      for (const goal of write.goals) {
        const check = write.checkOf(goal);
        if (check === undefined) {
          continue;
        }
        const now = read.get(check.folder);
        const before = readStamp(check.stamp);
        if (
          now !== undefined &&
          before !== null &&
          (check.result === 'passed' || userDecides(check)) &&
          finishedAt.get(goal.id) === (check.finishedAt?.getTime() ?? null)
        ) {
          const proof: GoalCheckProof =
            now.stamp === null
              ? check.proof
              : now.stamp.root === before.root && now.stamp.tree === before.tree
                ? 'current'
                : 'stale';
          if (proof !== check.proof || now.note !== check.stampNote) {
            if (proof === 'stale' && check.proof !== 'stale') {
              stale.push(goal);
            }
            check.proof = proof;
            check.stampNote = now.note;
            changed = true;
          }
        }
        if (turnEnd) {
          const unproven =
            goal.status !== 'dropped' && !isProven(goal, check) ? true : null;
          if ((goal.unprovenAtTurnEnd ?? null) !== unproven) {
            goal.unprovenAtTurnEnd = unproven;
            changed = true;
          }
        }
      }
      const shown = stale.filter(
        (goal) =>
          write.checkOf(goal)?.neverStale !== true &&
          !userDecides(write.checkOf(goal)),
      );
      if (shown.length > 0) {
        write.notes.push({
          kind: 'out_of_date',
          goalIds: shown.map((goal) => goalIdOf(goal.number)),
          title: 'Out of date',
          detail: `${shown.map((goal) => goal.text).join('; ')} · the code changed after the check`,
        });
      }
      return changed ? [] : { unchanged: '' };
    });
  }

  /** What a stopped daemon left: a check cut off is `interrupted`, a passed one never told closes its goal. */
  async recoverChecks(
    runId: string,
  ): Promise<{ goal: RunGoal; asker: GoalAsker | null; passed: boolean }[]> {
    const left: {
      goal: RunGoal;
      asker: GoalAsker | null;
      passed: boolean;
    }[] = [];
    await this.write(runId, async (write) => {
      for (const goal of write.goals) {
        const check = write.checkOf(goal);
        if (check === undefined || check.activity === 'waiting_approval') {
          continue;
        }
        const cutOff = isChecking(check);
        const asked = check.pendingEvidence;
        if (!cutOff && asked === null) {
          continue;
        }
        const asker = readAsker(check.askedBy);
        if (cutOff) {
          check.activity = 'none';
          check.lastAttempt = 'interrupted';
        }
        const passed =
          !cutOff && check.result === 'passed' && check.lastAttempt === null;
        if (passed && goal.status === 'open') {
          closeGoal(goal, 'achieved', asked ?? checkEvidence(check), 'geniro');
        }
        forgetAsk(check);
        if (asked !== null) {
          left.push({ goal: goalToWire(goal, check), asker, passed });
        }
      }
      return [];
    });
    return left;
  }

  /** The cards of an archived run come off: nobody can answer them. */
  async forgetCards(runId: string): Promise<string[]> {
    const ids = await this.standingCardIds(runId);
    for (const id of ids) {
      await this.dropCard(runId, id);
    }
    return ids;
  }

  /** Write one line about the goals into the run's feed. */
  async note(runId: string, event: GoalEventRow): Promise<void> {
    await this.notices?.info(
      runId,
      event.detail === null ? event.title : `${event.title} — ${event.detail}`,
      { goalEvent: event },
    );
  }

  /** A change of the wording or the check: applied, put to the user, or refused. */
  private changeGoal(
    write: GoalsWrite,
    actor: GoalActor,
    goal: Goal,
    patch: GoalPatch,
  ): 'done' | 'asked' | Refusal {
    const check = write.checkOf(goal);
    if (actor.kind === 'agent') {
      if (
        (patch.text === undefined || patch.text === goal.text) &&
        !changesCheck(check, patch.check)
      ) {
        this.applyCheck(write, actor, goal, patch.check);
        return 'done';
      }
      const held = this.holdAgentChange(write, actor, goal, {
        kind: 'change',
        ...(patch.text === undefined ? {} : { text: patch.text }),
        ...(patch.check === undefined
          ? {}
          : { check: patch.check === null ? null : specOf(patch.check) }),
        ...(patch.reason === undefined ? {} : { reason: patch.reason }),
      });
      if (held !== null) {
        return held;
      }
      const hadCheck = goal.checkSince !== null;
      const unmarked = check?.neverStale === true;
      const before = goal.text;
      if (patch.text !== undefined && patch.text !== goal.text) {
        goal.text = patch.text;
        if (check !== undefined) {
          forgetResult(check);
          check.neverStale = false;
        }
      }
      this.applyCheck(write, actor, goal, patch.check);
      if (hadCheck || goal.source === 'user') {
        write.notes.push({
          kind: 'goal_changed',
          goalIds: [goalIdOf(goal.number)],
          title: 'The agent changed a goal',
          detail: `${before === goal.text ? goal.text : `${before} → ${goal.text}`}${unmarked && write.checkOf(goal)?.neverStale !== true ? ' · it can go out of date again' : ''}`,
        });
      }
      goal.memberId = memberOf(actor);
      return 'done';
    }
    if (patch.text !== undefined) {
      if (patch.text !== goal.text || patch.check === undefined) {
        goal.byUser = true;
      }
      goal.text = patch.text;
      goal.memberId = null;
    }
    if (changesCheck(check, patch.check)) {
      goal.byUser = true;
      goal.memberId = null;
    }
    this.applyCheck(write, actor, goal, patch.check);
    return 'done';
  }

  /**
   * The three answers an agent's change of an existing goal may get before it
   * is applied: refused while its check is out, put on the user's card when the
   * goal is protected, or null — go ahead.
   */
  private holdAgentChange(
    write: GoalsWrite,
    actor: GoalActor,
    goal: Goal,
    asked: Pick<StoredGoalChange, 'kind' | 'text' | 'check' | 'reason'>,
  ): 'asked' | Refusal | null {
    if (actor.kind === 'user') {
      return null;
    }
    const id = goalIdOf(goal.number);
    const check = write.checkOf(goal);
    if (isChecking(check)) {
      return stillChecking(id);
    }
    if (!asksBeforeChange(goal, check)) {
      return null;
    }
    if (goal.pendingChange !== null) {
      return refuse(
        'GOAL_CHANGE_PENDING',
        `the user has not answered your last request to change ${id} yet`,
      );
    }
    goal.pendingChange = JSON.stringify({
      ...asked,
      basis: basisOf(goal, check),
      askedBy: actor.asker ?? null,
      cardRequestId: randomUUID(),
    } satisfies StoredGoalChange);
    write.effects.cardsChanged = true;
    return 'asked';
  }

  /** Exactly what a change card showed, on the user's word: its command may run. */
  private applyChange(
    write: GoalsWrite,
    goal: Goal,
    change: StoredGoalChange,
  ): void {
    const actor: GoalActor = {
      kind: 'agent',
      memberId: change.askedBy?.memberId ?? null,
    };
    if (change.kind === 'remove') {
      goal.deletedAt = new Date();
      return;
    }
    const check = write.checkOf(goal);
    if (change.kind === 'drop') {
      letRunGo(goal, check, write.effects);
      closeGoal(
        goal,
        'dropped',
        change.reason ?? 'Dropped with your approval',
        'agent',
      );
      goal.memberId = memberOf(actor);
      return;
    }
    if (change.text !== undefined && change.text !== goal.text) {
      goal.text = change.text;
      letRunGo(goal, check, write.effects);
      if (check !== undefined) {
        forgetResult(check);
        check.neverStale = false;
      }
    }
    this.applyCheck(
      write,
      actor,
      goal,
      change.check === undefined || change.check === null
        ? change.check
        : { ...change.check, approved: true, allowedByUser: true },
    );
    goal.memberId = memberOf(actor);
  }

  private applyCheck(
    write: GoalsWrite,
    actor: GoalActor,
    goal: Goal,
    draft: GoalCheckDraft | null | undefined,
  ): void {
    if (draft === undefined) {
      return;
    }
    const check = write.checkOf(goal);
    if (draft === null) {
      if (check !== undefined) {
        write.dropCheck(goal);
        openUnlessUsers(goal);
      }
      return;
    }
    if (check !== undefined && sameCommand(check, draft)) {
      check.timeoutMinutes = draft.timeoutMinutes;
      if (userDecides(check)) {
        return;
      }
      if (draft.neverStale !== undefined) {
        check.neverStale = draft.neverStale;
      }
      // The user's mark or limit on a command they did not write is no permission to run it.
      if (draft.allowedByUser === true) {
        approve(check, 'user');
      } else if (
        draft.approved &&
        actor.kind === 'agent' &&
        !isAllowedByUser(check)
      ) {
        approve(check, 'rules');
      }
      return;
    }
    write.putCheck(goal, draft, actor);
    openUnlessUsers(goal);
  }

  private newGoal(
    write: GoalsWrite,
    actor: GoalActor,
    draft: GoalDraft,
    number: number,
  ): Goal {
    const { em, run } = write;
    const goal = em.create(
      Goal,
      {
        runId: run.id,
        number,
        teamSlug: librarySlugOf(run.teamId),
        memberId: memberOf(actor),
        text: draft.text,
        source: draft.source,
        byUser: actor.kind === 'user',
        status: 'open',
        evidence: null,
        closedAt: null,
        closedBy: null,
        pendingChange: null,
        checkSince: null,
        checkFailedAt: null,
        unprovenAtTurnEnd: null,
      },
      { partial: true },
    );
    em.persist(goal);
    if (draft.check !== undefined) {
      write.putCheck(goal, draft.check, actor);
    }
    return goal;
  }

  private async checksOf(
    runId: string,
    em: EntityManager,
  ): Promise<Map<string, GoalCheck>> {
    const rows = (await this.checkDao?.listByRun(runId, em)) ?? [];
    return new Map(rows.map((row) => [row.goalId, row]));
  }

  private async read(runId: string, em: EntityManager): Promise<RunGoal[]> {
    const checks = await this.checksOf(runId, em);
    return (await this.goalDao.listByRun(runId, em)).map((goal) =>
      goalToWire(goal, checks.get(goal.id)),
    );
  }

  private async write(
    runId: string,
    change: (
      write: GoalsWrite,
    ) => Promise<Goal[] | Replaced | Refusal | Unchanged>,
  ): Promise<GoalsWriteOutcome> {
    const effects: GoalsEffects = {
      runId,
      droppedChecks: [],
      cardsChanged: false,
    };
    const notes: GoalEventRow[] = [];
    const outcome = await this.writes.run(
      runId,
      async (): Promise<GoalsWriteOutcome> => {
        const em = this.em.fork();
        const run = await this.runDao.getById(runId, em);
        if (run === null) {
          return refuse('RUN_NOT_FOUND', 'this run no longer exists');
        }
        const checks = await this.checksOf(runId, em);
        const goals = await this.goalDao.listByRun(runId, em);
        let card: string | null = null;
        const write: GoalsWrite = {
          goals,
          em,
          run,
          checkOf: (goal) => checks.get(goal.id),
          allowedKeys: new Set(
            [...checks.values()].flatMap((check) =>
              isAllowedByUser(check) ? [checkApprovalKey(check)] : [],
            ),
          ),
          effects,
          notes,
          putCheck: (goal, draft, actor) => {
            const standing = checks.get(goal.id);
            if (standing !== undefined) {
              leaveCard(standing, effects);
              if (isChecking(standing)) {
                effects.droppedChecks.push(goal.id);
              }
            }
            const row = standing ?? new GoalCheck();
            Object.assign(row, freshCheck(goal, draft, actor, write));
            goal.checkSince ??= new Date();
            if (standing === undefined) {
              em.persist(row);
              checks.set(goal.id, row);
            }
          },
          dropCheck: (goal) => {
            const standing = checks.get(goal.id);
            if (standing === undefined) {
              return;
            }
            leaveCard(standing, effects);
            if (isChecking(standing)) {
              effects.droppedChecks.push(goal.id);
            }
            checks.delete(goal.id);
            em.remove(standing);
          },
          permissionCard: () => {
            effects.cardsChanged = true;
            card ??=
              [...checks.values()].find((check) => check.cardRequestId !== null)
                ?.cardRequestId ?? randomUUID();
            return card;
          },
        };
        const changed = await change(write);
        if ('code' in changed) {
          return { status: 'refused', ...changed };
        }
        settle([...goals, ...changedOf(changed)], checks, effects);
        await em.flush();
        const wire = (goal: Goal): RunGoal =>
          goalToWire(goal, checks.get(goal.id));
        const after = await this.read(runId, em);
        if ('unchanged' in changed) {
          return {
            status: 'unchanged',
            goals: after,
            reason: changed.unchanged,
          };
        }
        await this.project(runId, after, em);
        return 'kept' in changed
          ? {
              status: 'ok',
              goals: after,
              changed: changed.changed.map(wire),
              kept: changed.kept.map(wire),
              ...(changed.asked === undefined
                ? {}
                : { asked: changed.asked.map(wire) }),
              ...(changed.declined === undefined
                ? {}
                : { declined: changed.declined }),
            }
          : { status: 'ok', goals: after, changed: changed.map(wire) };
      },
    );
    if (outcome.status !== 'refused') {
      this.announceEffects(effects);
      for (const note of notes) {
        await this.note(runId, note);
      }
    }
    return outcome;
  }

  private announceEffects(effects: GoalsEffects): void {
    if (effects.droppedChecks.length === 0 && !effects.cardsChanged) {
      return;
    }
    for (const listener of this.effectListeners) {
      listener(effects);
    }
  }

  /**
   * Keep the run's column and every client in step with the table. The table
   * is the record, so a failure here is logged and never refuses the write.
   */
  private async project(
    runId: string,
    goals: RunGoal[],
    em: EntityManager,
  ): Promise<void> {
    try {
      await this.runDao.updateWithoutActivity(
        runId,
        { goals: writeRunGoals(goals) },
        em,
      );
    } catch (err) {
      this.logger.warn(
        `run ${runId} recorded its goals but could not update its goals column: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
    // Read now, not with the write: `record_outcome` writes the column on its
    // own chain, and an outcome read before it would be announced over it.
    const recorded = await this.runDao.threadOutcomeOf(runId, this.em.fork());
    this.bus.publishRunStatus({
      runId,
      status: null,
      goals,
      outcome: threadOutcomeOf(readThreadOutcome(recorded), goals),
    });
  }
}

/** What `set` saved, the open goals it left as they were, and what went to the user. */
interface Replaced {
  changed: Goal[];
  kept: Goal[];
  asked?: Goal[];
  declined?: { id: string; reason: string }[];
}

interface Refusal {
  code: GoalRefusalCode;
  reason: string;
}

interface Unchanged {
  unchanged: string;
}

function changedOf(changed: Goal[] | Replaced | Unchanged): Goal[] {
  if ('unchanged' in changed) {
    return [];
  }
  return 'kept' in changed ? changed.changed : changed;
}

/**
 * What every write leaves behind: a card whose goal moved on is retired, a
 * check of a goal the user closed or that left the list may not run, and a goal
 * proven again is closed for the outcome once more.
 */
function settle(
  goals: readonly Goal[],
  checks: ReadonlyMap<string, GoalCheck>,
  effects: GoalsEffects,
): void {
  for (const goal of new Set(goals)) {
    const check = checks.get(goal.id);
    const gone = goal.deletedAt !== null && goal.deletedAt !== undefined;
    const change = readGoalChange(goal.pendingChange ?? null);
    if (change !== null && (gone || !basisHolds(change, goal, check))) {
      goal.pendingChange = null;
      effects.cardsChanged = true;
    }
    if (check !== undefined) {
      const over =
        gone ||
        goal.status === 'dropped' ||
        goal.status === 'not_achieved' ||
        (goal.status === 'achieved' && goal.closedBy === 'user');
      if (
        check.activity === 'waiting_approval' &&
        (over || isApproved(check))
      ) {
        leaveCard(check, effects);
        forgetAsk(check);
      }
      if (gone || (over && goal.closedBy === 'user')) {
        letRunGo(goal, check, effects);
      }
    }
    if (
      goal.unprovenAtTurnEnd === true &&
      (check === undefined || isProven(goal, check))
    ) {
      goal.unprovenAtTurnEnd = null;
    }
  }
}

/** Whether a goal and its check are still what the user's screen showed. */
function isAsSeen(
  goal: Goal,
  check: GoalCheck | undefined,
  seen: GoalSeen | null,
): boolean {
  return (
    check !== undefined &&
    seen !== null &&
    seen.text === goal.text &&
    seen.kind === checkKind(check) &&
    seen.shown === (readShown(check.shown)?.id ?? null)
  );
}

/** End a check that is out: whatever its command answers is no result of this goal. */
function letRunGo(
  goal: Goal,
  check: GoalCheck | undefined,
  effects: GoalsEffects,
): void {
  if (check !== undefined && isChecking(check)) {
    effects.droppedChecks.push(goal.id);
    check.activity = 'none';
    check.attempt = null;
    forgetAsk(check);
  }
}

/** Take a check off the permission card it stands on. */
function leaveCard(check: GoalCheck, effects: GoalsEffects): void {
  if (check.cardRequestId !== null) {
    effects.cardsChanged = true;
    check.cardRequestId = null;
  }
  if (check.activity === 'waiting_approval') {
    check.activity = 'none';
  }
}

function freshCheck(
  goal: Goal,
  draft: GoalCheckDraft,
  actor: GoalActor,
  write: GoalsWrite,
): Partial<GoalCheck> {
  const key = checkApprovalKey(draft);
  const noCommand = userDecides(draft);
  const approvedBy: GoalCheckApprover | null = noCommand
    ? null
    : actor.kind === 'user' ||
        draft.allowedByUser === true ||
        write.allowedKeys.has(key)
      ? 'user'
      : draft.approved
        ? 'rules'
        : null;
  const approved = approvedBy !== null;
  const waits = !approved && !noCommand;
  return {
    goalId: goal.id,
    runId: goal.runId,
    kind: checkKind(draft),
    command: draft.command,
    folder: draft.folder,
    timeoutMinutes: draft.timeoutMinutes,
    setBy: actor.kind,
    setByMember: memberOf(actor),
    approvedKey: approved ? key : null,
    approvedBy,
    activity: waits ? 'waiting_approval' : 'none',
    attempt: null,
    cardRequestId: waits ? write.permissionCard() : null,
    pendingEvidence: null,
    askedBy:
      actor.kind === 'agent' && actor.asker !== undefined
        ? JSON.stringify(actor.asker)
        : null,
    result: 'none',
    lastAttempt: null,
    exitCode: null,
    startedAt: null,
    finishedAt: null,
    touched: null,
    output: null,
    stamp: null,
    stampNote: null,
    shown: null,
    proof: 'none',
    neverStale:
      actor.kind === 'user' && !noCommand && draft.neverStale === true,
  };
}

function approve(check: GoalCheck, by: GoalCheckApprover): void {
  check.approvedKey = checkApprovalKey(check);
  check.approvedBy = by;
}

function queueCheck(goal: Goal, check: GoalCheck): CheckTicket {
  check.activity = 'queued';
  check.attempt = randomUUID();
  const asker =
    check.pendingEvidence === null ? null : readAsker(check.askedBy);
  return {
    goalId: goal.id,
    id: goalIdOf(goal.number),
    command: check.command,
    folder: check.folder,
    timeoutMinutes: check.timeoutMinutes,
    attempt: check.attempt,
    memberId: asker?.memberId ?? check.setByMember,
    asker,
  };
}

function forgetAsk(check: GoalCheck): void {
  check.pendingEvidence = null;
  check.askedBy = null;
}

function forgetResult(check: GoalCheck): void {
  check.result = 'none';
  check.lastAttempt = null;
  check.exitCode = null;
  check.finishedAt = null;
  check.touched = null;
  check.output = null;
  check.stamp = null;
  check.stampNote = null;
  check.shown = null;
  check.proof = 'none';
}

/** What the code was as the user was shown a goal, or confirmed one unasked. */
function stampDecision(check: GoalCheck, code: CodeRead | null): void {
  check.finishedAt = new Date();
  check.stamp =
    (code?.stamp ?? null) === null ? null : JSON.stringify(code!.stamp);
  check.stampNote = code?.note ?? null;
  check.proof = check.stamp === null ? 'unidentified' : 'current';
}

function closeGoal(
  goal: Goal,
  status: GoalClosingStatus,
  evidence: string,
  by: GoalClosedBy,
): void {
  goal.status = status;
  goal.evidence = evidence;
  goal.closedAt = new Date();
  goal.closedBy = by;
}

function openGoal(goal: Goal): void {
  goal.status = 'open';
  goal.evidence = null;
  goal.closedAt = null;
  goal.closedBy = null;
}

/** A goal whose check was replaced or taken off is open again, unless the user closed it. */
function openUnlessUsers(goal: Goal): void {
  if (goal.status === 'achieved' && goal.closedBy !== 'user') {
    openGoal(goal);
  }
}

function basisOf(
  goal: Goal,
  check: GoalCheck | undefined,
): StoredGoalChange['basis'] {
  return {
    text: goal.text,
    status: goal.status,
    kind: check === undefined ? null : checkKind(check),
    command: check?.command ?? null,
    folder: check?.folder ?? null,
    timeoutMinutes: check?.timeoutMinutes ?? null,
  };
}

function basisHolds(
  change: StoredGoalChange,
  goal: Goal,
  check: GoalCheck | undefined,
): boolean {
  const now = basisOf(goal, check);
  return (
    now.text === change.basis.text &&
    now.status === change.basis.status &&
    now.kind ===
      (change.basis.kind ??
        (change.basis.command === null ? null : 'command')) &&
    now.command === change.basis.command &&
    now.folder === change.basis.folder &&
    now.timeoutMinutes === change.basis.timeoutMinutes
  );
}

function sameSpec(check: GoalCheck, draft: GoalCheckSpec): boolean {
  return (
    sameCommand(check, draft) && check.timeoutMinutes === draft.timeoutMinutes
  );
}

/** Whether a patch puts on another check, takes one off or gives it another limit. */
function changesCheck(
  check: GoalCheck | undefined,
  asked: GoalCheckDraft | null | undefined,
): boolean {
  if (asked === undefined) {
    return false;
  }
  return asked === null
    ? check !== undefined
    : check === undefined || !sameSpec(check, asked);
}

/** Whether a draft in a goal's own words is that goal: both name the same command. */
function sameCheck(check: GoalCheck | undefined, draft: GoalDraft): boolean {
  return (
    check !== undefined &&
    draft.check !== undefined &&
    sameCommand(check, draft.check)
  );
}

/** One feed line for an agent's unasked change of goals the user asked for, or of ones with a check. */
function noteChange(
  write: GoalsWrite,
  actor: GoalActor,
  kind: GoalEventRow['kind'],
  goals: readonly Goal[],
  did: string,
  reason?: string,
): void {
  if (actor.kind === 'user') {
    return;
  }
  const told = goals.filter(
    (goal) => goal.source === 'user' || (goal.checkSince ?? null) !== null,
  );
  if (told.length === 0) {
    return;
  }
  write.notes.push({
    kind,
    goalIds: told.map((goal) => goalIdOf(goal.number)),
    title: `The agent ${did} ${told.length === 1 ? 'a goal' : `${told.length} goals`}`,
    detail:
      told.map((goal) => goal.text).join('; ') +
      (reason === undefined ? '' : ` (${reason})`),
  });
}

function onCommit(stamp: CodeStamp | null): string {
  return stamp === null || stamp.sha === null
    ? ''
    : ` on ${stamp.sha.slice(0, 7)}${stamp.dirty ? ' with uncommitted changes' : ''}`;
}

function checkEvidence(check: GoalCheck): string {
  return `Geniro ran the check: exit 0${onCommit(readStamp(check.stamp))}`;
}

/**
 * Whether an agent's `set` leaves this goal standing. Who wrote a goal older
 * than `byUser` is unknown, and `source` stays `agent` on one the user
 * reworded, so every such goal does: keeping an agent's goal costs a line,
 * losing the user's costs the goal.
 */
function keptForUser(goal: Goal): boolean {
  return goal.byUser !== false;
}

function find(goals: readonly Goal[], id: string): Goal | null {
  const match = /^g(\d+)$/i.exec(id.trim());
  const number = match === null ? null : Number(match[1]);
  return goals.find((goal) => goal.number === number) ?? null;
}

function memberIdOf(memberId: string | null): string | null {
  return memberId === SINGLE_AGENT_NODE ? null : memberId;
}

function memberOf(actor: GoalActor): string | null {
  return actor.kind === 'agent' ? memberIdOf(actor.memberId) : null;
}

function refuse(
  code: GoalRefusalCode,
  reason: string,
): Refusal & {
  status: 'refused';
} {
  return { status: 'refused', code, reason };
}

function closedAlready(goal: Goal, requested: GoalClosingStatus): Unchanged {
  const nothing = `${goalIdOf(goal.number)} is already closed (${goal.status}) — nothing changed`;
  return {
    unchanged:
      goal.status === requested
        ? nothing
        : `${nothing}; reopen it first to close it as ${requested}`,
  };
}

function notFound(id: string): Refusal {
  return { code: 'GOAL_NOT_FOUND', reason: `this run has no goal ${id}` };
}

function noCheck(id: string): Refusal {
  return { code: 'GOAL_NO_CHECK', reason: `${id} has no check to run` };
}

function onlyTheUser(id: string): Refusal {
  return {
    code: 'GOAL_NEEDS_USER',
    reason: `only the user can confirm ${id}: show it to them with complete, and it closes when they do`,
  };
}

function stillChecking(id: string): Refusal {
  return {
    code: 'GOAL_CHECKING',
    reason: `the check of ${id} is still running — wait for its result, then send this again`,
  };
}

function tooMany(): Refusal {
  return {
    code: 'TOO_MANY_GOALS',
    reason: `a run holds at most ${GOALS_PER_RUN} goals; close or remove some, or keep the list to the few that decide whether the task is done`,
  };
}
