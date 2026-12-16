import { homedir } from 'node:os';
import { normalize } from 'node:path';

import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable } from '@nestjs/common';

import { AgentAdapterRegistry } from '../../agents/services/agent-adapter.registry';
import { ResourceCardService } from '../../agents/services/resource-card.service';
import { resolveValidConfigDir } from '../../agents/utils/resolve-config-dir';
import { ProjectDao } from '../../projects/dao/project.dao';
import type { AgentKind } from '../../runs/runs.types';
import { TaskDao } from '../../tasks/dao/task.dao';
import { configDirToken } from '../utils/config-dir-redaction';

/** One CLI profile Geniro already knows. */
export interface CliProfile {
  agentKind: AgentKind;
  configDir: string;
  /** The user's name for it, else its folder's own name. */
  name: string;
}

export type CliProfileAnswer =
  | { ok: true; profile: CliProfile }
  | { ok: false; code: string; message: string };

/**
 * The CLI profiles an agent may name for another agent: those the user named in
 * Settings and those a project or a card already runs on. Any other folder is
 * refused, so an agent cannot point a CLI at a folder the user never chose.
 */
@Injectable()
export class CliProfilesService {
  constructor(
    private readonly em: EntityManager,
    private readonly resources: ResourceCardService,
    private readonly projects: ProjectDao,
    private readonly tasks: TaskDao,
    private readonly adapters: AgentAdapterRegistry,
  ) {}

  /** Every known profile, the user's own names first, one entry per CLI and folder. */
  async list(): Promise<CliProfile[]> {
    const em = this.em.fork();
    const projects = await this.projects.listAll(em);
    const agentOf = new Map(
      projects.map((project) => [project.id, project.agentKind]),
    );
    const recorded = [
      ...projects,
      ...(await this.tasks.listBoardFacts(em)).map((task) => ({
        agentKind: task.agentKind ?? agentOf.get(task.projectId) ?? null,
        configDir: task.configDir,
      })),
    ];
    const known = new Map<string, CliProfile>();
    const add = (agentKind: AgentKind, configDir: string): void => {
      const key = `${agentKind}\n${folderOf(configDir)}`;
      if (!known.has(key)) {
        known.set(key, { agentKind, configDir, name: this.nameOf(configDir) });
      }
    };
    for (const { agentKind, configDir } of this.resources.configProfiles()) {
      add(agentKind, configDir);
    }
    for (const { agentKind, configDir } of recorded) {
      if (agentKind !== null && configDir !== null) {
        add(agentKind, configDir);
      }
    }
    return [...known.values()];
  }

  nameOf(configDir: string): string {
    return this.resources.profileName(configDir);
  }

  /** The known profile `agentKind` runs on when an agent names `value`: its token or its folder. */
  async find(agentKind: AgentKind, value: string): Promise<CliProfileAnswer> {
    const wanted = value.trim();
    const named = (await this.list()).filter(
      ({ configDir }) =>
        configDirToken(configDir) === wanted ||
        folderOf(configDir) === folderOf(wanted),
    );
    const cli = this.adapters.for(agentKind).getConfig();
    const profile = named.find((known) => known.agentKind === agentKind);
    if (profile === undefined) {
      const other = named[0];
      return other === undefined
        ? refused(
            'CONFIG_DIR_UNKNOWN',
            `configDir "${wanted}" is no CLI profile Geniro knows: pass one board_vocabulary lists under \`profiles\`; the user adds a new one in Settings → Agents`,
          )
        : refused(
            'CONFIG_DIR_OTHER_CLI',
            `the profile "${other.name}" belongs to ${this.adapters.for(other.agentKind).getConfig().identity.displayName}, and this agent runs ${cli.identity.displayName}`,
          );
    }
    if (cli.configDir.unavailableReason !== null) {
      return refused('CONFIG_DIR_UNSUPPORTED', cli.configDir.unavailableReason);
    }
    try {
      resolveValidConfigDir(profile.configDir);
    } catch (error) {
      return refused(
        'CONFIG_DIR_UNUSABLE',
        `the profile "${profile.name}" cannot be used: ${error instanceof Error ? error.message : 'its folder cannot be read'}`,
      );
    }
    return { ok: true, profile };
  }
}

/** A folder as two spellings of it compare: `~` expanded, no trailing slash. */
function folderOf(path: string): string {
  const expanded =
    path === '~' || path.startsWith('~/') ? homedir() + path.slice(1) : path;
  return normalize(expanded).replace(/(?<=.)\/+$/, '');
}

function refused(code: string, message: string): CliProfileAnswer {
  return { ok: false, code, message };
}
