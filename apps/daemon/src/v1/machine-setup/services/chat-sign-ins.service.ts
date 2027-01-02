import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable } from '@nestjs/common';
import { NotFoundException } from '@packages/common';

import { RunDao } from '../../agents/dao/run.dao';
import { machineIdOf } from '../../machines/utils/machine-location';
import type { Run } from '../../runs/entity/run.entity';
import type { AgentKind } from '../../runs/runs.types';
import { poolMembersOf } from '../../teams/utils/agent-pool';
import { readTeamSnapshot } from '../../teams/utils/team-snapshot';
import type {
  BeginChatSignIn,
  CancelChatSignIn,
  ChatSignInCode,
} from '../machine-setup.types';
import { MachineSetup } from './machine-setup.service';

/** What a chat may do of a machine's setup: sign an agent of its own in, on the machine it runs on. */
@Injectable()
export class ChatSignIns {
  constructor(
    private readonly em: EntityManager,
    private readonly runDao: RunDao,
    private readonly setup: MachineSetup,
  ) {}

  async begin(runId: string, { agent }: BeginChatSignIn): Promise<void> {
    this.setup.signInForChat(await this.machineOf(runId, agent), agent, runId);
  }

  async giveCode(
    runId: string,
    { agent, id, code }: ChatSignInCode,
  ): Promise<void> {
    const machineId = await this.machineOf(runId, agent);
    await this.setup.giveCodeForChat(machineId, agent, { id, runId }, code);
  }

  async cancel(runId: string, { agent, id }: CancelChatSignIn): Promise<void> {
    const machineId = await this.machineOf(runId, agent);
    this.setup.cancelForChat(machineId, agent, { id, runId });
  }

  private async machineOf(runId: string, agent: AgentKind): Promise<string> {
    const run = await this.runDao.getById(runId, this.em.fork());
    const machineId = machineIdOf(run?.location);
    if (run === null || machineId === null || !agentsOf(run).includes(agent)) {
      throw new NotFoundException(
        'CHAT_SIGN_IN_UNKNOWN',
        'This chat works with no such agent on a server.',
      );
    }
    return machineId;
  }
}

function agentsOf(run: Run): (AgentKind | null)[] {
  return run.teamId === null
    ? [run.agentKind]
    : (readTeamSnapshot(run.teamSnapshot)?.members ?? []).flatMap((member) =>
        poolMembersOf(member).map(({ agent }) => agent),
      );
}
