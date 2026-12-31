import { Injectable } from '@nestjs/common';
import { ConflictException } from '@packages/common';
import { z } from 'zod';

import {
  type BrowserHostCardInput,
  HOME_CARD_TOOLS,
  HOST_BROWSER_HOST_CARD,
  SINGLE_AGENT_NODE,
} from '../../agents/chat.types';
import { ItemDao } from '../../agents/dao/item.dao';
import { RunDao } from '../../agents/dao/run.dao';
import { AgentAdapterRegistry } from '../../agents/services/agent-adapter.registry';
import { BROWSER_SESSION_OPTION } from '../../agents/services/browser.broker';
import { BrowserHostApprovals } from '../../browser/services/browser-host-approvals.service';
import type { ChatAskOf } from '../../machines/machines.types';
import type { Run } from '../../runs/entity/run.entity';
import { cardWaitsForMac } from '../../agents/utils/host-resource-card';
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
  /** A device paired with this Mac pressed it. */
  guest?: boolean;
}

/** What went with a yes. */
interface Yes {
  answer?: string;
  optionId?: string;
}

const verdictSchema = z.object({
  allow: z.boolean(),
  answer: z.string().optional(),
  optionId: z.string().optional(),
});
const askedVerdictSchema = z.object({
  ask: verdictSchema.extend({
    kind: z.literal('answerCard'),
    request: z.string(),
    /** What the user said to the manager that passes it on. */
    userWords: z.string().optional(),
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
  /** By chat and card, the user's yes that passed on to its machine. */
  private readonly yeses = new Map<string, Yes>();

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
    if (answer?.allow !== true) {
      return () => undefined;
    }
    const row = await this.rowOf(press.runId, answer.card);
    if (row === null) {
      return () => undefined;
    }
    if (HOME_CARD_TOOLS.has(row.toolName)) {
      return this.remember(press, answer, row);
    }
    if (row.toolName !== HOST_BROWSER_HOST_CARD || answer.byManager) {
      return () => undefined;
    }
    return answer.optionId === BROWSER_SESSION_OPTION
      ? this.hosts.approveAll(press.runId, answer.card)
      : this.hosts.approve(
          press.runId,
          (row.input as BrowserHostCardInput).host,
          answer.card,
        );
  }

  /** The user's yes to a card about what this Mac keeps, once. */
  takePress(runId: string, card: string): Yes | null {
    const key = yesKey(runId, card);
    const yes = this.yeses.get(key) ?? null;
    this.yeses.delete(key);
    return yes;
  }

  /** What only the Mac itself may approve is no yes from anywhere else. */
  private remember(
    { runId, guest }: Press,
    answer: Answered,
    row: { toolName: string; input: unknown },
  ): () => void {
    if (
      (guest === true || answer.byManager) &&
      cardWaitsForMac(row.toolName, row.input)
    ) {
      return () => undefined;
    }
    const key = yesKey(runId, answer.card);
    const { answer: text, optionId } = answer;
    this.yeses.set(key, {
      ...(text === undefined ? {} : { answer: text }),
      ...(optionId === undefined ? {} : { optionId }),
    });
    return () => this.yeses.delete(key);
  }

  /** What holds once the machine put the chat in its card's settings; the card is this Mac's own. */
  async cardSet(
    runId: string,
    { settings, membersInAuto }: ChatAskOf<'cardSettings'>,
  ): Promise<void> {
    const run = await this.runs.getById(runId, this.rows.fork());
    if (run === null) {
      return;
    }
    if (run.teamId === null) {
      if (settings.approval !== undefined) {
        await this.copies.setUnattended(
          runId,
          SINGLE_AGENT_NODE,
          isUnattendedApproval(settings.approval),
        );
      }
    } else if (membersInAuto) {
      for (const { id } of readTeamSnapshot(run.teamSnapshot)?.members ?? []) {
        await this.copies.setUnattended(runId, id, true);
      }
    }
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

  /** The card as the user read it. */
  async rowOf(
    runId: string,
    card: string,
  ): Promise<{ toolName: string; input: unknown } | null> {
    const read = async () => {
      const row = await this.rows.cardOf(runId, card);
      return typeof row?.toolName === 'string'
        ? { toolName: row.toolName, input: row.input }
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
function answeredIn({ path, body }: Press): Answered | null {
  const pressed = VERDICT.exec(path)?.[1];
  const own = verdictSchema.safeParse(body);
  const relayed = askedVerdictSchema.safeParse(body);
  const answer =
    pressed !== undefined && own.success
      ? {
          ...own.data,
          request: decodeURIComponent(pressed),
          userWords: undefined,
        }
      : relayed.data?.ask;
  return answer === undefined
    ? null
    : {
        card: answer.request,
        allow: answer.allow,
        answer: answer.answer,
        optionId: answer.optionId,
        byManager: answer.userWords !== undefined,
      };
}

interface Answered extends Yes {
  card: string;
  allow: boolean;
  /** The manager passes on what the user said to it. */
  byManager: boolean;
}

function yesKey(runId: string, card: string): string {
  return `${runId}\n${card}`;
}
