import { randomUUID } from 'node:crypto';

import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable } from '@nestjs/common';
import { NotFoundException } from '@packages/common';

import type { ItemWire } from '../../agents/chat.types';
import { RunDao } from '../../agents/dao/run.dao';
import { ChatService } from '../../agents/services/chat.service';
import { MachineActs } from '../../machines/services/machine-acts.service';
import type { Run } from '../../runs/entity/run.entity';
import { TeamExecutorService } from './team-executor.service';

export interface RunMessage {
  text: string;
  /** Whether a person said it, whom the run may then wait for. */
  byPerson: boolean;
  messageId?: string;
}

/** A message into a chat, whichever service runs it and wherever it runs. */
@Injectable()
export class RunMessagesService {
  constructor(
    private readonly em: EntityManager,
    private readonly runs: RunDao,
    private readonly chats: ChatService,
    private readonly executor: TeamExecutorService,
    private readonly acts: MachineActs,
  ) {
    this.acts.answers('message', async (runId, ask) => {
      const run = await this.runs.getById(runId, this.em.fork());
      if (run === null) {
        throw new NotFoundException('RUN_NOT_FOUND', `run ${runId} not found`);
      }
      return this.sendHere(run, ask);
    });
  }

  send(
    runId: string,
    { text, byPerson, messageId = randomUUID() }: RunMessage,
  ): Promise<{ seq: number }> {
    return this.acts.ask(runId, { kind: 'message', text, byPerson, messageId });
  }

  sendHere(
    run: Pick<Run, 'id' | 'teamId'>,
    { text, byPerson, messageId }: RunMessage,
  ): Promise<ItemWire> {
    return run.teamId === null
      ? this.chats.sendMessage(run.id, text, [], {
          clientMessageId: messageId,
          byPerson,
        })
      : this.executor.sendMessage(
          run.id,
          text,
          [],
          messageId,
          undefined,
          undefined,
          undefined,
          undefined,
          false,
          undefined,
          byPerson,
        );
  }
}
