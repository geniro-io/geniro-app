import { randomUUID } from 'node:crypto';

import { Injectable, Logger } from '@nestjs/common';

import type { ItemKind } from '../../runs/runs.types';
import type { RunAwaiting, VerdictVia } from '../chat.types';
import { cardWaitsForMac } from '../utils/host-resource-card';
import { asRecord } from '../utils/json-util';

/** One paused tool call waiting on a user verdict. */
export interface PendingApproval {
  runId: string;
  memberId: string;
  requestId: string;
  toolName: string;
  input: unknown;
  /**
   * Whether this is the agent ASKING something (AskUserQuestion and its
   * per-CLI equivalents) rather than a tool call held at the permission gate.
   *
   * Recorded by the tracker rather than re-derived here, because deciding it
   * needs that CLI's own `questionToolName` — an adapter fact
   * (`.claude/rules/agent-adapters.md`), and both tracking sites have already
   * computed it to choose the card they persist. A registry that re-answered it
   * would be a second reading of the same question, free to disagree with the
   * card the user is looking at.
   */
  question: boolean;
  /**
   * The agent asks leave for a call of its own, a script's included. Marked
   * where such a card is raised: any other, a card added later too, is answered
   * on Geniro's own screens alone.
   */
  agentCall?: true;
  /**
   * Whether this card OUTLIVES the turn that raised it — a question, a plan or
   * a patch whose agent was told to stop and wait, because its CLI's MCP
   * client will not hold a call open for a person
   * (`AdapterConfig.hostQuestionDeferredReason`), or a card another module
   * raised through `ChatService.raiseOwnedCard` (a team proposal), which
   * never holds a call open at all.
   *
   * It is the one entry {@link ApprovalRegistry.sweepNode} leaves alone. Every
   * other pending card is a PARKED CALL, so a settled turn means nobody is on
   * the line and the card has to be retired or its buttons answer into
   * nothing; this one has no call behind it by construction — its `respond`
   * starts a new turn — so the settle says nothing about whether it can still
   * be answered. Retiring it at the settle is exactly the "expired — the turn
   * ended before an answer" the deferred ask exists to stop.
   *
   * Absent means false, so nothing that tracks an ordinary approval changes.
   */
  deferred?: boolean;
  /**
   * Whether this deferred card stands ACROSS turns — a card another module owns
   * (`ChatService.raiseOwnedCard`, a team proposal), or a code-mode script's
   * call once its `execute` answered (`CodeModeService`), which a new turn does
   * not retire and which counts as `awaiting` only while no turn runs. Absent
   * means false: a question, plan or project card is retired by the next turn.
   *
   * TWIN PARSER: the renderer's `standsAcrossTurns`
   * (`apps/ui/src/renderer/chats/geniro-tool.ts`) names the tools whose card is
   * one; a new owned card is added there too.
   */
  standing?: boolean;
  /**
   * Delivers the verdict to the owning turn (persisting the verdict item on
   * success). Returns whether the turn was still live to receive it.
   * `answer` carries the user's picked option / typed text for a question
   * card (AskUserQuestion) — absent for plain tool approvals. `optionId` names
   * the remembering option the user picked off a permission card ("allow for
   * this session") — absent for a one-time Approve or Deny.
   *
   * On a {@link deferred} entry there is no turn to be live: it persists the
   * verdict and starts a new one, and accepting it means the answer was taken
   * rather than that anything received it synchronously.
   *
   * A question's responder accepts with a promise that settles once the verdict
   * row is written and the agent has the answer ({@link handedOver}).
   */
  respond: (
    allow: boolean,
    answer?: string,
    optionId?: string,
  ) => boolean | Promise<void>;
  /**
   * Set by {@link ApprovalRegistry.resolve} on an accepted verdict. Whatever is
   * sent along with an answer goes out after it, never ahead of the answer.
   */
  handedOver?: Promise<void>;
  /** The accepted verdict itself, set with {@link handedOver}. */
  given?: { allow: boolean; answer?: string; userWords?: string };
}

/** What the user said that a verdict is given on, when no press of theirs gives it. */
export interface SpokenFor {
  userWords: string;
  /** Said ahead of the question, as a standing permission: nobody saw this card. */
  ahead?: true;
}

/** Answers a question for the user under a permission of theirs. */
export interface StandingAnswerer {
  /** Whether the card may be answered at all; only then is it kept from the user meanwhile. */
  mayAnswer(entry: PendingApproval): boolean;
  /** Answers the card through {@link ApprovalRegistry.resolve}, or says it is the user's. */
  answer(entry: PendingApproval): Promise<boolean>;
  /** The card is the user's after all. */
  left(entry: PendingApproval): void;
}

/**
 * In-flight approval requests across all runs, keyed by (runId, requestId).
 * The team executor tracks a request when an `ask` member pauses; the WS
 * gateway resolves it when the user's verdict arrives. Entries are dropped on
 * resolve and swept when their member's turn settles (a turn that dies with a
 * pending approval must not leak it — resolve() on a swept entry is a no-op,
 * reported back to the gateway as `false`).
 */
@Injectable()
export class ApprovalRegistry {
  private readonly logger = new Logger(ApprovalRegistry.name);
  private readonly pending = new Map<string, PendingApproval>();
  private readonly answered = new Set<(runId: string) => void>();
  private standing: StandingAnswerer | null = null;
  /** Cards a standing permission is being read for: nobody is asked yet. */
  private readonly deciding = new Set<PendingApproval>();
  /** The user's words behind each verdict a manager passed on, until its row is written. */
  private readonly passedOn = new Map<string, SpokenFor>();

  private key(runId: string, requestId: string): string {
    return `${runId}::${requestId}`;
  }

  /**
   * The id a CLI-raised card is known by — this registry's key, the `id` on its
   * transcript row, and so the `requestId` the WS verdict carries back — for
   * one request the CLI itself numbered `protocolId`.
   *
   * Never the protocol id alone, because a CLI's request ids are unique only
   * within ONE PROCESS: an ACP agent numbers its requests `n:0`, `n:1`, … per
   * connection (cursor-agent's `sendRequest` is a bare `this.#i++`). Two cursor
   * members of one team run, or two calls to one cursor callee, both parked
   * `n:1`; the second track overwrote the first and a verdict pressed on A's
   * card answered B. The renderer is keyed the same way — one verdict row
   * closes every card carrying its id — so the same reuse across a RESPAWNED
   * process, or a request a later turn re-offers after its first card was
   * retired, drew the new card already answered or already expired.
   *
   * `scope` names the process for whoever reads the id (a team's session
   * key); the random tail is what makes it unique — across processes, respawns
   * and daemon restarts alike. The minting caller keeps `protocolId` to answer
   * the CLI with: only this side of the daemon ever sees a card id.
   */
  mintCardId(protocolId: string, scope?: string): string {
    const tail = randomUUID().slice(0, 8);
    return scope === undefined
      ? `${protocolId}#${tail}`
      : `${scope}#${protocolId}#${tail}`;
  }

  track(approval: PendingApproval): void {
    const key = this.key(approval.runId, approval.requestId);
    const displaced = this.pending.get(key);
    if (displaced !== undefined) {
      // Card ids are minted unique, so reaching this is a caller reusing one —
      // and the card it displaces stays on screen with buttons that now answer
      // THIS request. Nothing else would notice, so it is said.
      this.logger.warn(
        `run ${approval.runId}: approval ${approval.requestId} for '${approval.toolName}' on ${approval.memberId} ` +
          `replaced one still pending for '${displaced.toolName}' on ${displaced.memberId} — a verdict on either card now answers the new request`,
      );
    }
    this.pending.set(key, approval);
    void this.decide(approval);
  }

  answerBy(standing: StandingAnswerer | null): void {
    this.standing = standing;
  }

  /** Offer one open card to the user's standing permission; true when it was answered. */
  async decide(entry: PendingApproval): Promise<boolean> {
    const { standing } = this;
    if (
      standing === null ||
      !this.isOpen(entry) ||
      !standing.mayAnswer(entry)
    ) {
      return false;
    }
    this.deciding.add(entry);
    let answered = false;
    try {
      answered = await standing.answer(entry);
    } catch (error) {
      this.logger.error(
        `run ${entry.runId}: card ${entry.requestId} is left to the user, its permission could not be read: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    this.deciding.delete(entry);
    if (!answered && this.isOpen(entry)) {
      standing.left(entry);
    }
    return answered;
  }

  private isOpen(entry: PendingApproval): boolean {
    return this.pending.get(this.key(entry.runId, entry.requestId)) === entry;
  }

  /**
   * Whether this verdict may not answer its card: an Approve that did not come
   * from the Mac, on a card whose write only the Mac may make
   * (`cardWaitsForMac`). The card stays pending for the Mac's press.
   */
  waitsForMac(
    runId: string,
    requestId: string,
    allow: boolean,
    via: VerdictVia | undefined,
  ): boolean {
    const entry = this.pending.get(this.key(runId, requestId));
    return (
      entry !== undefined &&
      allow &&
      via !== 'desktop' &&
      cardWaitsForMac(entry.toolName, entry.input)
    );
  }

  /**
   * Deliver a verdict; false when the request is unknown, settled, or dead, and
   * when it {@link waitsForMac}. `via` is where the press came from; absent
   * reads as not the Mac. `spoken` is what the user said to the manager
   * that passes this answer on, kept for the verdict's row ({@link verdictRow}).
   */
  resolve(
    runId: string,
    requestId: string,
    allow: boolean,
    answer?: string,
    optionId?: string,
    via?: VerdictVia,
    spoken?: SpokenFor,
  ): boolean {
    const key = this.key(runId, requestId);
    const entry = this.pending.get(key);
    if (!entry || this.waitsForMac(runId, requestId, allow, via)) {
      return false;
    }
    this.pending.delete(key);
    if (spoken !== undefined) {
      this.passedOn.set(key, spoken);
    }
    const accepted = this.respondTo(entry, allow, answer, optionId);
    if (accepted === false) {
      this.passedOn.delete(key);
      return false;
    }
    entry.handedOver = accepted === true ? Promise.resolve() : accepted;
    entry.given = {
      allow,
      ...(answer === undefined ? {} : { answer }),
      ...(spoken === undefined ? {} : { userWords: spoken.userWords }),
    };
    if (spoken?.ahead !== true) {
      for (const listener of this.answered) {
        listener(runId);
      }
    }
    return true;
  }

  /**
   * A row's payload as it is stored: a verdict a manager passed on also names
   * it and the user's words.
   */
  verdictRow(runId: string, kind: ItemKind, payload: unknown): unknown {
    const record = kind === 'approval_verdict' ? asRecord(payload) : null;
    if (record === null || typeof record.id !== 'string') {
      return payload;
    }
    const key = this.key(runId, record.id);
    const spoken = this.passedOn.get(key);
    if (spoken === undefined) {
      return payload;
    }
    this.passedOn.delete(key);
    return { ...record, via: 'manager', ...spoken };
  }

  /** Hear every card a person answered. */
  onAnswered(listener: (runId: string) => void): void {
    this.answered.add(listener);
  }

  private respondTo(
    entry: PendingApproval,
    allow: boolean,
    answer: string | undefined,
    optionId: string | undefined,
  ): boolean | Promise<void> {
    // Arity-preserving: a plain approve/deny keeps the historical one-arg
    // call shape — responders can't observe the difference, but call-shape
    // assertions (spies) on the pre-M4 wire stay byte-identical.
    if (optionId !== undefined) {
      return entry.respond(allow, answer, optionId);
    }
    return answer === undefined
      ? entry.respond(allow)
      : entry.respond(allow, answer);
  }

  /**
   * Drop ONE pending approval without delivering a verdict, and return what was
   * dropped — or null when it had already been answered or swept.
   *
   * The single-request twin of {@link sweepNode}, carrying the same obligation:
   * the caller MUST record the returned entry as an `unanswerable` transcript
   * item, or the card stays on the user's screen with live buttons that answer
   * into nothing.
   *
   * Separate from {@link resolve} because there is no verdict to deliver. This
   * is the CALLER giving up on its own call (an agent whose MCP client timed
   * the tool call out — see `ChatService`'s `abandonOnCancel`), and writing an
   * `approval_verdict` for it would put into the transcript an answer the user
   * never gave.
   */
  abandon(runId: string, requestId: string): PendingApproval | null {
    const key = this.key(runId, requestId);
    const entry = this.pending.get(key);
    if (!entry) {
      return null;
    }
    this.pending.delete(key);
    return entry;
  }

  /**
   * Drop every pending approval of one member's turn (turn settled or died) and
   * return what was dropped.
   *
   * The caller MUST record each returned entry as an `unanswerable` transcript
   * item (`utils/unanswerable.ts`): the card is already on the user's screen
   * with live buttons, and dropping the entry here only makes a verdict fail
   * silently. Returning the entries rather than void is what lets every settle
   * path close its cards from the same data the sweep acted on.
   */
  sweepNode(
    runId: string,
    memberId: string,
    /** The cards that stand although this turn ended. */
    keeps: (requestId: string) => boolean = () => false,
  ): PendingApproval[] {
    const swept: PendingApproval[] = [];
    for (const [key, entry] of this.pending) {
      // A DEFERRED card is not this turn's to retire — see `PendingApproval`.
      if (
        entry.runId === runId &&
        entry.memberId === memberId &&
        !entry.deferred &&
        !keeps(entry.requestId)
      ) {
        this.pending.delete(key);
        swept.push(entry);
      }
    }
    return swept;
  }

  /**
   * Drop every DEFERRED card of one run and return what was dropped — the
   * counterpart of {@link sweepNode} for the entries it deliberately skips.
   *
   * It carries the same obligation: each returned entry MUST be written as an
   * `unanswerable` transcript item, or the card stays on screen answering into
   * nothing.
   *
   * Two callers, and they are the two ways a standing card stops being the
   * thing the run is waiting on. A NEW TURN supersedes it — the user typed
   * something else, so the agent has already moved on and a card offering to
   * answer a question it is no longer asking is a trap. And a run TEARDOWN
   * takes it with everything else.
   *
   * `only` narrows the sweep: a new turn retires the run's deferred questions,
   * plans and project cards, while a {@link PendingApproval.standing} card (a
   * team proposal) stays until its owner retires it.
   */
  sweepDeferred(
    runId: string,
    only: (entry: PendingApproval) => boolean = () => true,
  ): PendingApproval[] {
    const swept: PendingApproval[] = [];
    for (const [key, entry] of this.pending) {
      if (entry.runId === runId && entry.deferred === true && only(entry)) {
        this.pending.delete(key);
        swept.push(entry);
      }
    }
    return swept;
  }

  /**
   * What this run is parked on, for the badge — or null when it is parked on
   * nothing.
   *
   * A question outranks an approval when both are open: a turn holding a
   * permission gate AND a question is blocked on the question in the sense the
   * user cares about (the agent is asking them something), and "waiting for
   * approval" would send them looking for a button when what is on screen is a
   * prompt.
   *
   * Read from the live map rather than from the transcript, which is what makes
   * it correct for a run nobody is looking at: the persisted items would say
   * the same thing, but only a client subscribed to that run's room ever
   * receives them.
   */
  awaitingFor(
    runId: string,
    ignore: (entry: PendingApproval) => boolean = () => false,
  ): RunAwaiting | null {
    let found: RunAwaiting | null = null;
    for (const entry of this.pending.values()) {
      if (entry.runId !== runId || this.deciding.has(entry) || ignore(entry)) {
        continue;
      }
      if (entry.question) {
        return 'question';
      }
      found = 'approval';
    }
    return found;
  }

  /**
   * Pending approvals for a run. A reconnecting client replays approval cards
   * from the persisted items, not from here; `AgentActivityService` reads it to
   * tell a run waiting on the user from one still working.
   */
  listByRun(runId: string): PendingApproval[] {
    return [...this.pending.values()].filter((p) => p.runId === runId);
  }

  /** {@link listByRun} without the cards a standing permission is being read for. */
  waitingOnUser(runId: string): PendingApproval[] {
    return this.listByRun(runId).filter((entry) => !this.deciding.has(entry));
  }

  /** Every run with at least one card pending, whatever kind. */
  runIdsWithPending(): string[] {
    return [...new Set([...this.pending.values()].map((p) => p.runId))];
  }
}
