import { randomUUID } from 'node:crypto';

import { Injectable, Logger } from '@nestjs/common';

import type { HostRowWire, HostWake, HostWakeOwner } from '../chat.types';
import { lateResultNotice } from '../utils/late-script-result';
import { callSessionKey, nodeSessionKey } from '../utils/session-keys';

/**
 * Wakes an agent about work geniro did for it outside its turn — a share
 * that waited on the user's sign-in — the way a monitor's output wakes it,
 * but outside the monitor machinery: these wakes count against no monitor
 * limit and are held by their own deliveries (`HostWakeChatDelivery`,
 * `HostWakeGraphDelivery`).
 *
 * A leaf, so a module above `v1/agents` (shares) can publish without
 * importing the team executor that delivers to a team.
 */
@Injectable()
export class HostWakeBus {
  private readonly logger = new Logger(HostWakeBus.name);
  private readonly listeners = new Set<(wake: HostWake) => void>();

  publish(wake: HostWake): void {
    for (const listener of this.listeners) {
      try {
        listener(wake);
      } catch (err) {
        this.logger.error(
          `host wake ${wake.key} listener failed: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }
  }

  subscribe(listener: (wake: HostWake) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}

/**
 * The wake for a call an `execute` script stopped waiting on: its result is
 * the agent's next prompt, opened by a geniro row rather than a user message.
 */
export function lateResultWake(
  owner: HostWakeOwner,
  text: string,
  tool: string,
): HostWake {
  return {
    key: `script-result:${randomUUID()}`,
    owner,
    prompt: text,
    note: text,
    row: lateResultRow(tool, text, true),
    onDelivered: () => undefined,
  };
}

/** The geniro row the late result of `tool` arrives under, woke when it opens a turn rather than joins one. */
export function lateResultRow(
  tool: string,
  text: string,
  woke: boolean,
): HostRowWire {
  return {
    severity: 'info',
    message: lateResultNotice(tool, text),
    woke,
    lateResult: true,
    lateResultTools: [tool],
  };
}

/** The session key a wake's note is owed under: a chat's run, a member, or a callee conversation. */
export function hostWakeSessionKey(owner: HostWake['owner']): string {
  if (owner.target === 'chat') {
    return owner.runId;
  }
  return owner.conversationId === null
    ? nodeSessionKey(owner.runId, owner.memberId)
    : callSessionKey(owner.runId, owner.conversationId);
}

/** The wakes still allowed to go out; a withdrawn one is dropped unsent. */
export function unwithdrawn(wakes: Iterable<HostWake>): HostWake[] {
  return [...wakes].filter((wake) => wake.withdrawn?.() !== true);
}

/** The wakes a turn is still due for, of those {@link unwithdrawn} kept. */
export async function stillDue(
  wakes: readonly HostWake[],
): Promise<HostWake[]> {
  const verdicts = await Promise.all(
    wakes.map(async (wake) => (await wake.stale?.()) !== true),
  );
  return wakes.filter((_, index) => verdicts[index]);
}

/** Several wakes for one conversation, as the one turn they open. */
export function joinHostWakes(wakes: readonly HostWake[]): {
  prompt: string;
  row: HostRowWire;
} {
  const threadWake = wakes.find((wake) => wake.row.threadWake !== undefined)
    ?.row.threadWake;
  const threadDone = wakes.flatMap((wake) => wake.row.threadDone ?? []);
  const startGroups = wakes.flatMap((wake) => wake.row.startGroups ?? []);
  const shown = wakes.filter((wake) => wake.row.lateResult !== true);
  const lateResultTools = [
    ...new Set(wakes.flatMap((wake) => wake.row.lateResultTools ?? [])),
  ];
  return {
    prompt: wakes.map((wake) => wake.prompt).join('\n\n'),
    row: {
      severity: 'info',
      message: [
        ...new Set(
          (shown.length === 0 ? wakes : shown).map((wake) => wake.row.message),
        ),
      ].join(' '),
      ...(shown.length === 0
        ? {
            lateResult: true as const,
            ...(lateResultTools.length === 0 ? {} : { lateResultTools }),
          }
        : {}),
      ...(wakes.every((wake) => wake.row.commandEnd === true)
        ? { commandEnd: true as const }
        : {}),
      shares: wakes.flatMap((wake) => wake.row.shares ?? []),
      woke: true,
      ...(threadWake === undefined ? {} : { threadWake }),
      ...(wakes.some((wake) => wake.row.pullRequestWake === true)
        ? { pullRequestWake: true as const }
        : {}),
      ...(threadDone.length === 0 ? {} : { threadDone }),
      ...(startGroups.length === 0 ? {} : { startGroups }),
    },
  };
}
