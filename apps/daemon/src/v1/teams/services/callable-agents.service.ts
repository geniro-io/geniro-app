import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable, type OnModuleInit } from '@nestjs/common';
import { NotFoundException } from '@packages/common';

import {
  type SavedAgentWire,
  SavedAgentWireSchema,
} from '../../agent-library/agent-library.types';
import { AgentLibraryStore } from '../../agent-library/services/agent-library-store.service';
import { lookUp, namesOf } from '../../agent-library/utils/library-scope';
import { RunDao } from '../../agents/dao/run.dao';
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

  /** What a chat is told it can call. */
  async visibleTo(run: Run): Promise<SavedAgentWire[]> {
    return this.home.isAway(run.id)
      ? this.visibleAtHome(run)
      : this.library.visibleIn(run.projectId);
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
    const entries = this.library.entriesOf(files);
    const wanted = named.trim().toLowerCase();
    const here = entries.filter(
      ({ projectId }) => projectId === null || projectId === run.projectId,
    );
    const byId = here.filter(({ id }) => id.toLowerCase() === wanted);
    const matches =
      byId.length > 0
        ? byId
        : here.filter(({ name }) => name.toLowerCase() === wanted);
    const project =
      run.projectId === null
        ? null
        : await this.projects.getById(run.projectId, this.em.fork());
    // A name leads where a start by it would: to the project's own agent in its place.
    const reached = matches.map(({ id }) =>
      lookUp(entries, id, run.projectId, project?.agentId ?? null),
    );
    const several = reached.find((found) => found.kind === 'several');
    const ids = new Set(
      reached.flatMap((found) => (found.kind === 'found' ? [found.id] : [])),
    );
    if (several !== undefined || ids.size > 1) {
      return {
        refused: 'UNKNOWN_AGENT',
        reason: `'${named}' could be any of ${several === undefined ? [...ids].join(', ') : namesOf(several.entries)} here — name one by its handle`,
      };
    }
    const [id] = ids;
    if (id === undefined) {
      return {
        refused: 'UNKNOWN_AGENT',
        reason: `there is no agent '${named}' here — list_agents names those there are`,
      };
    }
    try {
      return { agent: this.library.wireOf(files, id) };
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
