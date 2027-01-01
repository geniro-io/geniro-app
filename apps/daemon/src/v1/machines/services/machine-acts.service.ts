import { Injectable } from '@nestjs/common';

import type {
  AttachBriefDelivery,
  ThreadMessageAnswer,
} from '../../agents/chat.types';
import type {
  ExternalAnswered,
  ExternalSent,
  ExternalStopped,
} from '../../external-api/external-api.types';
import type { ChatAsk, ChatAskOf } from '../machines.types';
import { MachineRuns } from './machine-runs.registry';

export interface ChatAnswers {
  message: { seq: number };
  programSend: ExternalSent;
  programAnswer: ExternalAnswered;
  programStop: ExternalStopped;
  threadMessage: ThreadMessageAnswer;
  /** Since when, by the clock of the machine the chat runs on. */
  permissionEnded: { endedAt: string };
  permissionHeld: { held: boolean };
  questionReturns: { read: true };
  addAgent: { added: boolean };
  taskInstructions: { written: boolean; branch: string | null };
  taskBrief: { delivery: AttachBriefDelivery };
  cardSettings: { set: true };
  /** False for a chat at work or waiting on the user, which goes on untouched. */
  archiveIdle: { archived: boolean };
  lessonRow: { written: true };
  lowerFlag: { lowered: true };
  /** Null where it could not be written. */
  raiseFlag: { seq: number | null };
  wake: { taken: boolean };
  held: { answered: boolean };
  /** False while it works, which leaves it and its folder alone. */
  finishWork: { done: boolean };
  /** Refused where the card takes no answer any more. */
  answerCard: { taken: true };
}
type Kind = keyof ChatAnswers;
type Doer<Of extends Kind> = (
  runId: string,
  ask: ChatAskOf<Of>,
) => Promise<ChatAnswers[Of]>;

export type MachineAct =
  | { kind: 'stop' }
  | { kind: 'archive' }
  /** It is archived there already: only its folder and the copy are left to do. */
  | { kind: 'archived' }
  | { kind: 'unarchive' }
  | { kind: 'delete' }
  /** Its card is finished. The folder stays of a chat the card was only attached to. */
  | { kind: 'finished'; keepFolder: boolean };

/** A file as this Geniro can open it, until `release`. */
export interface HeldFile {
  path: string;
  release: () => Promise<void>;
}

interface WayThere {
  ask: (runId: string, ask: ChatAsk) => Promise<unknown>;
  askAt: (machineId: string, runId: string, ask: ChatAsk) => Promise<unknown>;
  act: (runId: string, act: MachineAct) => Promise<void>;
  file: (runId: string, path: string) => Promise<HeldFile>;
}

const nothingReaches = (): Promise<never> =>
  Promise.reject(new Error('nothing reaches the machine of this chat yet'));

/**
 * What this Geniro does with a chat by itself, with no request of a window to
 * pass on, done where the chat runs. The service that owns an ask answers it
 * through `answers`, alike for a chat of this Geniro and for one another
 * Geniro keeps a copy of, so no caller asks where a chat runs.
 */
@Injectable()
export class MachineActs {
  private readonly doers = new Map<Kind, Doer<Kind>>();
  private there: WayThere = {
    ask: nothingReaches,
    askAt: nothingReaches,
    act: nothingReaches,
    file: nothingReaches,
  };

  constructor(private readonly runs: MachineRuns) {}

  use(there: Partial<WayThere>): void {
    this.there = { ...this.there, ...there };
  }

  answers<Of extends Kind>(kind: Of, doer: Doer<Of>): void {
    this.doers.set(kind, doer as unknown as Doer<Kind>);
  }

  isElsewhere(runId: string): boolean {
    return this.runs.has(runId);
  }

  async ask<Of extends Kind>(
    runId: string,
    ask: ChatAskOf<Of>,
  ): Promise<ChatAnswers[Of]> {
    return (await (this.runs.has(runId)
      ? this.there.ask(runId, ask)
      : this.perform(runId, ask))) as ChatAnswers[Of];
  }

  /** Of a chat whose place is known though no copy of it may be left here; null for this Geniro. */
  async askAt<Of extends Kind>(
    machineId: string | null,
    runId: string,
    ask: ChatAskOf<Of>,
  ): Promise<ChatAnswers[Of]> {
    return (await (machineId === null
      ? this.perform(runId, ask)
      : this.there.askAt(machineId, runId, ask))) as ChatAnswers[Of];
  }

  /** Done here, for this Geniro or for the one that keeps a copy of the chat. */
  async perform(runId: string, ask: ChatAsk): Promise<unknown> {
    const doer = this.doers.get(ask.kind);
    if (doer === undefined) {
      throw new Error(`nothing here answers ${ask.kind}`);
    }
    return doer(runId, ask);
  }

  /** A file the chat's agent names. One of another machine is brought here. */
  file(runId: string, path: string): Promise<HeldFile> {
    return this.runs.has(runId)
      ? this.there.file(runId, path)
      : Promise.resolve({ path, release: () => Promise.resolve() });
  }

  /** Done on the machine the chat runs on; false for a chat of this Mac, which the caller does itself. */
  async done(runId: string, act: MachineAct): Promise<boolean> {
    if (!this.runs.has(runId)) {
      return false;
    }
    await this.there.act(runId, act);
    return true;
  }
}
