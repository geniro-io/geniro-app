import { Injectable } from '@nestjs/common';
import { ConflictException } from '@packages/common';
import { z } from 'zod';

import {
  type BrowserHostCardInput,
  HOST_BROWSER_HOST_CARD,
  SINGLE_AGENT_NODE,
} from '../../agents/chat.types';
import { ItemDao } from '../../agents/dao/item.dao';
import { RunDao } from '../../agents/dao/run.dao';
import { AgentAdapterRegistry } from '../../agents/services/agent-adapter.registry';
import { BROWSER_SESSION_OPTION } from '../../agents/services/browser.broker';
import { BrowserHostApprovals } from '../../browser/services/browser-host-approvals.service';
import type { Run } from '../../runs/entity/run.entity';
import { readTeamSnapshot } from '../../teams/utils/team-snapshot';
import { isUnattendedApproval } from '../../teams/utils/unattended';
import { MachineCopyDao } from '../dao/machine-copy.dao';
import { MachineCopiesService } from './machine-copies.service';

/** Who of a chat asks: one member, in its own conversation or in one it answers a call in. */
export interface ChatCaller {
  memberId: string;
  conversationId: string | null;
}

/** What the user does with a chat of a machine, on its way there. */
interface Press {
  runId: string;
  method: string;
  path: string;
  body: unknown;
}

const verdictSchema = z.object({
  allow: z.boolean(),
  optionId: z.string().optional(),
});
const askedVerdictSchema = z.object({
  ask: verdictSchema.extend({
    kind: z.literal('answerCard'),
    request: z.string(),
    /** A manager passes it on: no yes of the user's own. */
    userWords: z.undefined().optional(),
  }),
});
const approvalSchema = z.object({ approval: z.string() });
const startedCallSchema = z.object({ calleeNodeId: z.string() });

const VERDICT = /\/questions\/([^/?]+)\/verdict$/;
const MEMBER_APPROVAL = /\/members\/([^/?]+)\/approval$/;

/**
 * What the user of this Mac let a chat on another machine do here, taken from
 * their own presses as they pass and never from what that machine says.
 */
@Injectable()
export class ChatPermits {
  constructor(
    private readonly rows: MachineCopyDao,
    private readonly runs: RunDao,
    private readonly items: ItemDao,
    private readonly copies: MachineCopiesService,
    private readonly hosts: BrowserHostApprovals,
    private readonly adapters: AgentAdapterRegistry,
  ) {}

  /** The chat as this Mac has it, when it was started here and is still worked; its caller, when one is named, is one of it. */
  async admit(runId: string, caller?: ChatCaller): Promise<Run> {
    const run = await this.workedHere(runId);
    if (caller === undefined || (await this.isOf(run, caller))) {
      return run;
    }
    // It may have joined a moment ago.
    await this.copies.catchUp(runId, true);
    const now = await this.workedHere(runId);
    if (await this.isOf(now, caller)) {
      return now;
    }
    throw new ConflictException(
      'CALLER_UNKNOWN',
      'This Mac knows no such agent in that chat',
    );
  }

  /** As the user reads it on this Mac. */
  nameOf(run: Run, memberId: string): string {
    const member = readTeamSnapshot(run.teamSnapshot)?.members.find(
      ({ id }) => id === memberId,
    );
    return (
      member?.name ??
      (run.agentKind === null
        ? memberId
        : this.adapters.for(run.agentKind).getConfig().identity.displayName)
    );
  }

  async isUnattended(runId: string, memberId: string): Promise<boolean> {
    const state = await this.copies.stateOf(runId);
    return state?.unattended.includes(memberId) === true;
  }

  /** What holds from the press itself: a site is opened the moment its answer reaches the machine. Answers how to take that back. */
  async before(press: Press): Promise<() => void> {
    const mode = modeIn(press);
    if (mode !== null && !mode.isUnattended) {
      await this.copies.setUnattended(press.runId, mode.memberId, false);
    }
    const answer = answeredIn(press);
    const host =
      answer?.allow === true
        ? await this.hostOf(press.runId, answer.card)
        : null;
    if (answer === null || host === null) {
      return () => undefined;
    }
    return answer.forAll
      ? this.hosts.approveAll(press.runId, answer.card)
      : this.hosts.approve(press.runId, host, answer.card);
  }

  /** What holds once the machine took it. */
  async after(press: Press): Promise<void> {
    const mode = modeIn(press);
    if (mode?.isUnattended === true) {
      await this.copies.setUnattended(press.runId, mode.memberId, true);
    }
    const answer = answeredIn(press);
    if (answer?.allow === false) {
      // An earlier yes to the same card may have been lost on its way.
      this.hosts.deny(press.runId, answer.card);
    }
  }

  private async workedHere(runId: string): Promise<Run> {
    const run = await this.runs.getById(runId, this.rows.fork());
    const state = await this.copies.stateOf(runId);
    if (run === null || state === null || state.source === null) {
      throw new ConflictException(
        'NOT_STARTED_HERE',
        'That chat was not started from this Mac',
      );
    }
    if (run.archivedAt !== null) {
      throw new ConflictException(
        'RUN_ARCHIVED',
        'That chat is in the archive of this Mac',
      );
    }
    return run;
  }

  private async isOf(
    run: Run,
    { memberId, conversationId }: ChatCaller,
  ): Promise<boolean> {
    const isMember =
      run.teamId === null
        ? memberId === SINGLE_AGENT_NODE
        : readTeamSnapshot(run.teamSnapshot)?.members.some(
            ({ id }) => id === memberId,
          ) === true;
    if (!isMember || conversationId === null) {
      return isMember;
    }
    const calls = await this.items.callRowsOf(
      run.id,
      [conversationId],
      this.rows.fork(),
    );
    return calls.some(
      ({ kind, payload }) =>
        kind === 'call_started' &&
        startedCallSchema.safeParse(JSON.parse(payload)).data?.calleeNodeId ===
          memberId,
    );
  }

  /** The site a card asks about, by the row the user read. */
  private async hostOf(runId: string, card: string): Promise<string | null> {
    const read = async (): Promise<string | null> => {
      const payload = await this.rows.cardOf(runId, card);
      return payload?.toolName === HOST_BROWSER_HOST_CARD
        ? (payload.input as BrowserHostCardInput).host
        : null;
    };
    const known = await read();
    if (known !== null) {
      return known;
    }
    await this.copies.catchUp(runId);
    return read();
  }
}

function modeIn({
  method,
  path,
  body,
}: Press): { memberId: string; isUnattended: boolean } | null {
  const memberId =
    method === 'PATCH' && path.endsWith('/settings')
      ? SINGLE_AGENT_NODE
      : method === 'PUT'
        ? MEMBER_APPROVAL.exec(path)?.[1]
        : undefined;
  const mode = approvalSchema.safeParse(body);
  return memberId === undefined || !mode.success
    ? null
    : {
        memberId: decodeURIComponent(memberId),
        isUnattended: isUnattendedApproval(mode.data.approval),
      };
}

/** By the user's own verdict alone: a program may answer no card that opens a site. */
function answeredIn({
  path,
  body,
}: Press): { card: string; allow: boolean; forAll: boolean } | null {
  const pressed = VERDICT.exec(path)?.[1];
  const own = verdictSchema.safeParse(body);
  const relayed = askedVerdictSchema.safeParse(body);
  const answer =
    pressed !== undefined && own.success
      ? { ...own.data, request: decodeURIComponent(pressed) }
      : relayed.data?.ask;
  return answer === undefined
    ? null
    : {
        card: answer.request,
        allow: answer.allow,
        forAll: answer.optionId === BROWSER_SESSION_OPTION,
      };
}
