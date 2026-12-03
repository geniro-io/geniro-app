import type { EntityManager } from '@mikro-orm/sqlite';

import { isTerminalRunStatus, type RunStatus } from '../../runs/runs.types';
import type { RunAwaiting, RunHoldUnit } from '../chat.types';
import type { RunDao } from '../dao/run.dao';
import type { WallTurnDao } from '../dao/wall-turn.dao';
import type { AgentEventBus } from '../services/agent-events.bus';
import { servedWorkedMs } from './wall-worked';

/**
 * The one write-then-announce implementation both execution paths (single-agent
 * chat and the team executor) share: persist the run's status, THEN publish it
 * so every connected client updates that run's badge — not just whichever run
 * the user happens to have open.
 *
 * Extracted rather than mirrored (`.claude/rules/daemon-module-structure.md`)
 * because the two paths write the same column for the same reason, and a
 * status written WITHOUT the announce goes stale invisibly: the row is correct
 * in SQLite while the sidebar keeps showing the old badge until something else
 * forces a refetch. The chat path fixed that behind a helper; the executor's
 * five writes kept calling `runDao.updateById` directly, so every team row
 * in the same sidebar still showed the stale badge. One function is what makes
 * that class of divergence impossible rather than merely unlikely.
 */
/**
 * Everything a status write says BESIDES the status itself.
 *
 * One object rather than four trailing parameters, and specifically because two
 * of them are booleans that sit next to each other: positionally,
 * `(…, null, null, false, true)` type-checks whichever way round the last two
 * go, and swapping them announces a compaction as a restore — suppressing the
 * summary instead of the banner, with nothing to catch it. Named at the call
 * site, that mistake cannot be written.
 */
export interface RunStatusAnnounce {
  /** What the run is doing right now, for a badge nobody is looking at. */
  activity?: string | null;
  /**
   * What the run is parked on, when a card outlives the turns around it — a
   * standing team proposal (`ChatService.awaitingOf`). Absent reads as
   * null, the answer for every other run; see the note in `writeRunStatus`.
   */
  awaiting?: RunAwaiting | null;
  /**
   * What the run has to SAY about this status — the agent's closing words, or
   * the failure's own message.
   *
   * It rides the announcement because the client that needs it is the one NOT
   * looking: a system notification about a background thread has to be able to
   * say what happened, and the run row it would otherwise read from is only as
   * fresh as the last list fetch — for a chat nobody has open, that is the
   * user's own message from before the turn started.
   *
   * Null on a settle the agent said nothing on, and on every non-terminal
   * write. Those two are told apart on the WIRE rather than here — see the
   * `isTerminalRunStatus` gate below.
   */
  summary?: string | null;
  /**
   * True when this settle's whole turn was the CLI's own context compaction —
   * see {@link RunStatusEvent.housekeeping}. Never set on a non-terminal write:
   * a compaction that a working turn ran mid-flight is not what this names.
   */
  housekeeping?: boolean;
  /** A turn geniro started for a monitor — see {@link RunStatusEvent.hostTurn}. */
  hostTurn?: boolean;
  /**
   * True when this write hands a status BACK rather than reaching a new one —
   * see {@link RunStatusEvent.restored}. Keeps the announce out of the client's
   * "a turn just ended" reading, and withholds `summary` so the restore does
   * not blank the sentence the real settle gave it.
   */
  restored?: boolean;
  /**
   * True when this settle writes no terminal ROW — see
   * {@link RunStatusEvent.noTerminalItem}.
   */
  noTerminalItem?: boolean;
  /**
   * The hold the run's turn stands in after this write — see
   * `RunStatusEvent.holdingFor`. A `running` written while a turn is held (an
   * off-turn stretch woken by a delegate's row) carries it, or the client reads
   * the status as the end of the hold and queues the user's message behind an
   * agent that is only waiting. Absent asserts nothing.
   */
  hold?: { open: number; unit: RunHoldUnit | null };
}

export async function writeRunStatus(
  deps: { runDao: RunDao; bus: AgentEventBus; wallTurns: WallTurnDao },
  em: EntityManager,
  runId: string,
  status: RunStatus,
  announce: RunStatusAnnounce = {},
): Promise<void> {
  await deps.runDao.updateById(runId, { status }, em);
  // Read AFTER the write, because that is what it describes: the row's own
  // `updatedAt` moved just now, and this is the only announce that can say so
  // (`RunStatusEvent.at`). Taken from the clock rather than read back off the
  // entity to keep the write one query — the two differ by the flush's own
  // latency, which is a sub-millisecond gap in a list ordered by seconds.
  const at = new Date().toISOString();
  // `awaiting: null` on EVERY status write, which is the one place it can be
  // stated once for both paths' many settle branches.
  //
  // It holds because a status write and an open card are mutually exclusive by
  // construction: every settle path sweeps its member's pending approvals (and
  // records each as `unanswerable`) BEFORE rolling the status up, and the only
  // non-terminal write is the `running` a fresh turn starts with, which no card
  // can predate. So a run whose status just changed is a run parked on nothing,
  // and saying so here is what keeps a `needs-input` badge from outliving the
  // turn it belonged to — the card is gone from the screen, and the badge would
  // have gone on claiming the user was the blocker.
  //
  // A deferred card is the exception `sweepNode` leaves standing. The null
  // here is still right for a question, plan or project card — the status write does
  // not know about that card — and the chat finalizer re-announces `awaiting`
  // afterwards when one remains. A standing team proposal, which outlives
  // every turn, is said by its caller through `announce.awaiting`.
  // A TERMINAL status always carries `summary`, null included; a non-terminal
  // one never does. The two are different statements and the wire has to keep
  // them apart: the client holds the last sentence it was given, so omitting a
  // settle's null left the previous turn's closing words standing and a
  // wordless turn announced them as its own — see `RunStatusEvent.summary`.
  const {
    activity = null,
    awaiting = null,
    summary = null,
    housekeeping = false,
    hostTurn = false,
    restored = false,
    noTerminalItem = false,
    hold,
  } = announce;
  const settled = isTerminalRunStatus(status);
  // The run's worked-time and tool-count TOTALS, on a settle alone.
  //
  // They ride this channel for the reason `taskList` does and `status` does
  // not: a client cannot derive a total from the event that moved it, and
  // nothing else refreshes the row between full listings — so a window that
  // fetched the run at open went on rendering the figures as they stood then,
  // for the life of the session. On a chat past the renderer's history page the
  // durable total outranks its own windowed fold, so the frozen copy is what
  // was drawn: the card's clock climbed through a turn and dropped back by the
  // whole of it at the settle, and the tool count never moved at all.
  //
  // Only on a settle, because that is the only moment they change, and one
  // extra read per turn is what an activity announce firing on every tool call
  // must not pay. A team run keeps its figures per NODE, so both come back
  // null there and the renderer's chat-only guard ignores them.
  //
  // Sent only when there is a figure to send, on the rule every optional field
  // here follows: absent asserts nothing, and these columns only ever GROW —
  // nothing nulls them once written — so a pair of nulls could never correct a
  // client's copy of anything. That is every team run (its figures live per
  // NODE) and every chat whose CLI has reported no timing and called no tool.
  const stored = settled ? await deps.runDao.readWork(runId, em) : null;
  // The worked time as every reader is served it: the CLI-reported total plus
  // the chat's wall-measured turns (`WallWorkService`), which the turn's own
  // catch-up recorded before this settle.
  const read =
    stored === null
      ? null
      : {
          ...stored,
          workedMs: servedWorkedMs(
            stored.workedMs,
            (await deps.wallTurns.chatSums([runId], em)).get(runId),
            stored,
          ),
        };
  const work =
    read !== null && (read.workedMs !== null || read.toolCalls !== null)
      ? read
      : null;
  // When the chat's prompt cache lapses, on the same settle-only read and the
  // same rule: absent asserts nothing, and once known it only moves forward.
  const cacheExpiry = read?.promptCacheExpiresAt ?? null;
  deps.bus.publishRunStatus({
    runId,
    status,
    activity,
    awaiting,
    at,
    ...(work === null
      ? {}
      : { workedMs: work.workedMs, toolCalls: work.toolCalls }),
    // The lifetime and its reason ride with the expiry they explain, and only
    // with it, so a client never pairs a new expiry with an older reason.
    ...(cacheExpiry === null
      ? {}
      : {
          promptCacheExpiresAt: cacheExpiry.toISOString(),
          ...(read?.promptCacheTtlMs !== null &&
          read?.promptCacheTtlMs !== undefined
            ? { promptCacheTtlMs: read.promptCacheTtlMs }
            : {}),
          promptCacheTtlReason: read?.promptCacheTtlReason ?? null,
        }),
    ...(settled && !restored ? { summary } : {}),
    // Only ever said out loud, never as a `false` nobody reads.
    ...(settled && housekeeping ? { housekeeping } : {}),
    ...(settled && hostTurn ? { hostTurn } : {}),
    ...(settled && restored ? { restored } : {}),
    ...(settled && noTerminalItem ? { noTerminalItem } : {}),
    ...(hold === undefined
      ? {}
      : { holdingFor: hold.open, holdingUnit: hold.unit }),
  });
}
