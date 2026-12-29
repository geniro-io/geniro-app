import { randomUUID } from 'node:crypto';

import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable } from '@nestjs/common';

import { AgentLibraryStore } from '../../agent-library/services/agent-library-store.service';
import { AgentAdapterRegistry } from '../../agents/services/agent-adapter.registry';
import { AgentVersionService } from '../../agents/services/agent-version.service';
import { EffortsService } from '../../agents/services/efforts.service';
import { ModelsService } from '../../agents/services/models.service';
import { ProcessRegistry } from '../../agents/services/process-registry';
import { childProcessHandle } from '../../agents/utils/child-handle';
import { ProjectDao } from '../../projects/dao/project.dao';
import type { AgentKind } from '../../runs/runs.types';
import {
  type CliProfile,
  CliProfilesService,
} from '../../teams/services/cli-profiles.service';
import { TeamStoreService } from '../../teams/services/team-store.service';
import { configDirToken } from '../../teams/utils/config-dir-redaction';
import { LabelInstructionDao } from '../dao/label-instruction.dao';
import { TaskDao } from '../dao/task.dao';
import { type BoardVocabulary, TASK_TYPES } from '../tasks.types';
import { parseLabels } from '../utils/task-labels';
import { TASK_TYPE_FACTS } from '../utils/task-types';

/**
 * The `board_vocabulary` answer: the card values that belong to this machine
 * — labels in use, teams, saved agents, CLIs, models, efforts, config directories — so an
 * agent filing a card spells them exactly instead of guessing.
 *
 * Every listing is read from where the app itself reads it (the board's rows,
 * the team library, each adapter's own config, the composer's cached model
 * and effort listings), so the answer cannot describe a vocabulary the board
 * does not have.
 */
@Injectable()
export class TaskBoardVocabularyService {
  constructor(
    private readonly em: EntityManager,
    private readonly taskDao: TaskDao,
    private readonly projectDao: ProjectDao,
    private readonly labelInstructionDao: LabelInstructionDao,
    private readonly teams: TeamStoreService,
    private readonly savedAgents: AgentLibraryStore,
    private readonly adapters: AgentAdapterRegistry,
    private readonly versions: AgentVersionService,
    private readonly processes: ProcessRegistry,
    private readonly models: ModelsService,
    private readonly efforts: EffortsService,
    private readonly profiles: CliProfilesService,
  ) {}

  async read(
    agentKind: AgentKind | null,
    model: string | null,
  ): Promise<BoardVocabulary> {
    const em = this.em.fork();
    const projects = await this.projectDao.listAll(em);
    const nameOf = new Map(
      projects.map((project) => [project.id, project.taskKey ?? project.name]),
    );
    const tasks = await this.taskDao.listBoardFacts(em);

    const labels = new Map<
      string,
      { cards: number; projects: Set<string>; instructionsFor: Set<string> }
    >();
    const entry = (label: string) => {
      let found = labels.get(label);
      if (found === undefined) {
        found = { cards: 0, projects: new Set(), instructionsFor: new Set() };
        labels.set(label, found);
      }
      return found;
    };
    for (const task of tasks) {
      for (const label of parseLabels(task.labels)) {
        const found = entry(label);
        found.cards += 1;
        found.projects.add(nameOf.get(task.projectId) ?? task.projectId);
      }
    }
    const instructedTypes = new Map<string, Set<string>>();
    for (const row of await this.labelInstructionDao.listForScope(null, em)) {
      const scope =
        row.projectId === null
          ? 'every project'
          : (nameOf.get(row.projectId) ?? row.projectId);
      if (row.kind === 'label') {
        entry(row.label).instructionsFor.add(scope);
        continue;
      }
      const scopes = instructedTypes.get(row.label) ?? new Set();
      instructedTypes.set(row.label, scopes.add(scope));
    }

    const configDirs = new Set<string>();
    for (const row of [...projects, ...tasks]) {
      if (row.configDir !== null) {
        configDirs.add(row.configDir);
      }
    }

    const profiles = await this.profiles.list();

    // Independent and each possibly slow (a `--version` spawn, a CLI
    // handshake for the models), so they are awaited together.
    const [teams, saved, agents, models] = await Promise.all([
      this.teams.list(),
      this.savedAgents.list(),
      Promise.all(
        [...this.adapters.all()].map(async ([kind, adapter]) => {
          const config = adapter.getConfig();
          return {
            agentKind: kind,
            name: config.identity.displayName,
            version: await this.versions.resolve(kind, {
              onSpawn: (child, spawnInfo) =>
                this.processes.register(
                  `board:version:${randomUUID()}`,
                  childProcessHandle(child, spawnInfo),
                ),
            }),
            approvalModes: [...config.approval.modes],
          };
        }),
      ),
      agentKind === null ? null : this.modelsOf(agentKind, model, profiles),
    ]);

    return {
      labels: [...labels.entries()]
        .map(([label, found]) => ({
          label,
          cards: found.cards,
          projects: [...found.projects].sort(),
          instructionsFor: [...found.instructionsFor].sort(),
        }))
        .sort((a, b) => b.cards - a.cards || a.label.localeCompare(b.label)),
      types: TASK_TYPES.map((type) => ({
        type,
        name: TASK_TYPE_FACTS[type].name,
        meaning: TASK_TYPE_FACTS[type].meaning,
        endsWith: TASK_TYPE_FACTS[type].result,
        instructionsFor: [...(instructedTypes.get(type) ?? [])].sort(),
      })),
      teams: teams.map((team) => ({
        slug: team.slug,
        name: team.name,
        description: team.description,
      })),
      savedAgents: saved.agents.map(({ id, agent, projectId }) => ({
        id,
        name: agent.name,
        role: agent.role ?? null,
        project:
          projectId === null ? null : (nameOf.get(projectId) ?? projectId),
      })),
      agents,
      configDirs: [...configDirs].sort(),
      profiles: profiles.map(({ configDir, ...profile }) => ({
        ...profile,
        configDir: configDirToken(configDir),
      })),
      ...(models === null ? {} : { models }),
    };
  }

  private async modelsOf(
    agentKind: AgentKind,
    model: string | null,
    profiles: readonly CliProfile[],
  ): Promise<NonNullable<BoardVocabulary['models']>> {
    const offered = async (configDir: string | null) => {
      const [models, efforts] = await Promise.all([
        this.models.list(agentKind, configDir),
        this.efforts.list(agentKind, model, configDir),
      ]);
      return { models: models.map(named), efforts };
    };
    const [{ models, efforts }, ...others] = await Promise.all([
      offered(null),
      ...profiles
        .filter((profile) => profile.agentKind === agentKind)
        .map(async ({ configDir, name }) => ({
          configDir: configDirToken(configDir),
          name,
          ...(await offered(configDir)),
        })),
    ]);
    const ids = (list: readonly { id: string }[]): string =>
      JSON.stringify(list.map(({ id }) => id));
    return {
      agentKind,
      models,
      profiles: others.map((other) => ({
        configDir: other.configDir,
        name: other.name,
        ...(ids(other.models) === ids(models) ? {} : { models: other.models }),
        efforts: other.efforts.efforts.map(named),
      })),
      efforts: efforts.efforts.map(named),
      effortsFor: model,
      effortsUnavailableReason: efforts.unavailableReason,
    };
  }
}

function named({ id, label }: { id: string; label: string }): {
  id: string;
  label: string;
} {
  return { id, label };
}
