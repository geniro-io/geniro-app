import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable, type OnModuleInit } from '@nestjs/common';
import { NotFoundException } from '@packages/common';

import {
  type SavedAgentWire,
  SavedAgentWireSchema,
} from '../../agent-library/agent-library.types';
import { AgentLibraryStore } from '../../agent-library/services/agent-library-store.service';
import { lookUpNamed } from '../../agent-library/utils/library-scope';
import { RunDao } from '../../agents/dao/run.dao';
import {
  isCommandCenterChat,
  speaksForUser,
} from '../../agents/utils/host-command-center';
import {
  type HomeAnswers,
  HomeAsks,
} from '../../machines/services/home-asks.service';
import { withoutOwnAccount } from '../../machines/utils/travelling-agent';
import { ProjectDao } from '../../projects/dao/project.dao';
import type { Run } from '../../runs/entity/run.entity';

type Found = HomeAnswers['agent'];

/** The saved agents a chat may call: of this library, or of the Mac it was started from, without their accounts there. */
@Injectable()
export class CallableAgents implements OnModuleInit {
  constructor(
    private readonly em: EntityManager,
    private readonly runDao: RunDao,
    private readonly projects: ProjectDao,
    private readonly library: AgentLibraryStore,
    private readonly home: HomeAsks,
  ) {}

  onModuleInit(): void {
    this.home.answers('agents', async (runId) => {
      const { projectId } = await this.runOf(runId);
      const agents = await this.library.visibleIn(projectId);
      return { agents: agents.map(travelling) };
    });
    this.home.answers('agent', async (runId, { named }) => {
      const found = await this.findHere(await this.runOf(runId), named);
      return 'agent' in found ? { agent: travelling(found.agent) } : found;
    });
  }

  /** What a chat is told it can call; the manager and a project's own chat, who may work a thread they start. */
  async visibleTo(run: Run): Promise<SavedAgentWire[]> {
    if (this.home.isAway(run.id)) {
      return this.visibleAtHome(run);
    }
    return isCommandCenterChat(run)
      ? (await this.library.list()).agents
      : this.library.visibleIn(
          speaksForUser(run) ? run.editsProjectId : run.projectId,
        );
  }

  /** Every agent an accepted call may still start, whatever project it lives in by now. */
  async left(run: Run): Promise<SavedAgentWire[]> {
    return this.home.isAway(run.id)
      ? this.visibleAtHome(run)
      : (await this.library.list()).agents;
  }

  async find(run: Run, named: string): Promise<Found> {
    if (!this.home.isAway(run.id)) {
      return this.findHere(run, named);
    }
    const found = await this.home.ask(run.id, { kind: 'agent', named });
    return 'agent' in found
      ? { agent: SavedAgentWireSchema.parse(found.agent) }
      : found;
  }

  private async visibleAtHome(run: Run): Promise<SavedAgentWire[]> {
    const { agents } = await this.home.ask(run.id, { kind: 'agents' });
    return agents.map((agent) => SavedAgentWireSchema.parse(agent));
  }

  private async findHere(run: Run, named: string): Promise<Found> {
    const files = await this.library.files();
    const project =
      run.projectId === null
        ? null
        : await this.projects.getById(run.projectId, this.em.fork());
    const found = lookUpNamed(
      this.library.entriesOf(files),
      named,
      run.projectId,
      project?.agentId ?? null,
    );
    if (found.kind === 'several') {
      return {
        refused: 'UNKNOWN_AGENT',
        reason: `'${named}' could be any of ${found.entries.map(({ id }) => id).join(', ')} here — name one by its handle`,
      };
    }
    if (found.kind !== 'found') {
      return {
        refused: 'UNKNOWN_AGENT',
        reason: `there is no agent '${named}' here — list_agents names those there are`,
      };
    }
    try {
      return { agent: this.library.wireOf(files, found.id) };
    } catch (error) {
      return {
        refused: 'AGENT_CANNOT_RUN',
        reason: `${error instanceof Error ? error.message : String(error)} — tell the user`,
      };
    }
  }

  private async runOf(runId: string): Promise<Run> {
    const run = await this.runDao.getById(runId, this.em.fork());
    if (run === null) {
      throw new NotFoundException('RUN_NOT_FOUND', `run ${runId} not found`);
    }
    return run;
  }
}

function travelling(entry: SavedAgentWire): SavedAgentWire {
  return { ...entry, agent: withoutOwnAccount(entry.agent) };
}
