import { Injectable } from '@nestjs/common';
import { BaseException, ConflictException } from '@packages/common';

import type { SavedAgentWire } from '../../agent-library/agent-library.types';
import type {
  HostToolFailure,
  ThreadMessageAnswer,
} from '../../agents/chat.types';
import type { BrowserOutcome, PreviewShot } from '../../browser/browser.types';
import type { McpToolResult } from '../../mcp/mcp.types';
import type { AgentShareOutcome } from '../../shares/shares.types';
import type { AccountSwitches } from '../../teams/utils/agent-pool';
import {
  type HomeAsk,
  type HomeAskOf,
  HomeAskSchema,
  type HomeReply,
  HomeReplySchema,
} from '../machines.types';
import { RunHomes } from './run-homes.registry';

/** A connection that was cut is back within this, and a chat just started has its Mac on the way. */
export const HOME_GRACE_MS = 10_000;
/** Longer than anything asked of a Mac takes there, a wait for a page included. */
export const HOME_ANSWER_MS = 90_000;

/** A Mac's answer for a chat it did not start: nothing was done. */
export const CHAT_UNKNOWN = 'CHAT_NOT_OF_THIS_MAC';

export const MAC_AWAY =
  'The Mac this chat was started from is not connected now, and this is there. Go on without it, or try again later.';
export const MAC_AWAY_CODE = 'MAC_AWAY';
/** Its answer was lost: what was asked may be done. */
export const MAC_LEFT_CODE = 'MAC_LEFT';
const MAC_LEFT =
  'The Mac this chat was started from stopped answering. What was asked may be done there: look before you ask again.';

export interface HomeAnswers {
  tool: McpToolResult;
  threadMessage: ThreadMessageAnswer;
  browser: BrowserOutcome;
  agents: { agents: SavedAgentWire[] };
  agent: { agent: SavedAgentWire } | { refused: string; reason: string };
  /** What a member of a saved team or agent has off there; null where it is of none. */
  connections: { switches: AccountSwitches | null };
  share: AgentShareOutcome;
  cardPrepare: unknown;
  cardWrite: unknown;
  previewPage: PreviewDrawing;
}
/** A page drawn in each theme, or why it was not. */
export type PreviewDrawing =
  | { status: 'drawn'; shots: PreviewShot[] }
  | { status: 'unavailable'; reason: string; failure?: HostToolFailure };
type Kind = keyof HomeAnswers;
type Doer<Of extends Kind> = (
  runId: string,
  ask: HomeAskOf<Of>,
) => Promise<HomeAnswers[Of]>;

export type HomeSend = (asked: {
  runId: string;
  ask: HomeAsk;
}) => Promise<unknown>;

interface HomeLine {
  id: string;
  send: HomeSend;
  left: Promise<null>;
  leave: () => void;
}

/**
 * Has done in the Geniro a chat was started from what only that one can do.
 * The service that owns an ask answers it through `answers`; here for a chat
 * of this Geniro, over the connection its Mac holds for one of a Mac.
 */
@Injectable()
export class HomeAsks {
  private readonly doers = new Map<Kind, Doer<Kind>>();
  private readonly lines = new Map<string, HomeLine[]>();
  private readonly arrivals = new Set<(home: string) => void>();

  constructor(private readonly homes: RunHomes) {}

  answers<Of extends Kind>(kind: Of, doer: Doer<Of>): void {
    this.doers.set(kind, doer as unknown as Doer<Kind>);
  }

  /** Whether the chat was started from another Geniro. */
  isAway(runId: string): boolean {
    return this.homeOf(runId) !== null;
  }

  /** Whether the Geniro it was started from would answer now. */
  isConnected(runId: string): boolean {
    return (this.lines.get(this.homeOf(runId) ?? '') ?? []).length > 0;
  }

  homeOf(runId: string): string | null {
    return this.homes.of(runId)?.geniroId ?? null;
  }

  /** The Geniro `home` can be asked through this connection from now on. */
  arrived(home: string, id: string, send: HomeSend): void {
    this.left(id);
    let leave = (): void => undefined;
    const left = new Promise<null>((resolve) => {
      leave = () => resolve(null);
    });
    this.lines.set(home, [
      ...(this.lines.get(home) ?? []),
      { id, send, left, leave },
    ]);
    for (const arrival of [...this.arrivals]) {
      arrival(home);
    }
  }

  onArrived(listener: (home: string) => void): () => void {
    this.arrivals.add(listener);
    return () => this.arrivals.delete(listener);
  }

  left(id: string): void {
    for (const [home, lines] of this.lines) {
      for (const line of lines) {
        if (line.id === id) {
          line.leave();
        }
      }
      this.lines.set(
        home,
        lines.filter((line) => line.id !== id),
      );
    }
  }

  async ask<Of extends Kind>(
    runId: string,
    ask: HomeAskOf<Of>,
  ): Promise<HomeAnswers[Of]> {
    const home = this.homes.of(runId);
    if (home === null) {
      return (await this.perform(runId, ask)) as HomeAnswers[Of];
    }
    if ((await this.lineTo(home.geniroId)) === null) {
      throw new ConflictException(MAC_AWAY_CODE, MAC_AWAY);
    }
    // Two Macs name one Geniro when the second was set up from a copy of the
    // first: only the one that knows the chat does what is asked.
    const lines = (this.lines.get(home.geniroId) ?? []).toReversed();
    for (const [at, line] of lines.entries()) {
      const reply = HomeReplySchema.safeParse(
        await Promise.race([
          line.send({ runId, ask }).catch(() => null),
          line.left,
        ]),
      );
      if (!reply.success) {
        break;
      }
      if (reply.data.ok) {
        return reply.data.value as HomeAnswers[Of];
      }
      const { code, message } = reply.data;
      if (code !== CHAT_UNKNOWN || at === lines.length - 1) {
        throw new BaseException(code, 409, { description: message });
      }
    }
    throw new ConflictException(MAC_LEFT_CODE, MAC_LEFT);
  }

  /** Done here for a chat of this Geniro that runs on another machine. */
  async answer(runId: string, asked: unknown): Promise<HomeReply> {
    const ask = HomeAskSchema.safeParse(asked);
    if (!ask.success) {
      return {
        ok: false,
        code: 'HOME_ASK_UNKNOWN',
        message: 'Geniro on that Mac cannot read what was asked of it',
      };
    }
    try {
      return { ok: true, value: await this.perform(runId, ask.data) };
    } catch (error) {
      return {
        ok: false,
        code: error instanceof BaseException ? error.errorCode : 'HOME_FAILED',
        message: error instanceof Error ? error.message : String(error),
      };
    }
  }

  private async perform(runId: string, ask: HomeAsk): Promise<unknown> {
    const doer = this.doers.get(ask.kind);
    if (doer === undefined) {
      throw new Error(`nothing here answers ${ask.kind}`);
    }
    return doer(runId, ask);
  }

  private async lineTo(home: string): Promise<HomeLine | null> {
    const latest = (): HomeLine | null => this.lines.get(home)?.at(-1) ?? null;
    if (latest() !== null) {
      return latest();
    }
    return new Promise((resolve) => {
      const done = (): void => {
        this.arrivals.delete(look);
        clearTimeout(timer);
        resolve(latest());
      };
      const look = (): void => {
        if (latest() !== null) {
          done();
        }
      };
      const timer = setTimeout(done, HOME_GRACE_MS);
      timer.unref();
      this.arrivals.add(look);
    });
  }
}
