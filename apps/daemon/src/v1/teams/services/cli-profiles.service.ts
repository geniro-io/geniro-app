import { homedir } from 'node:os';
import { normalize } from 'node:path';

import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable } from '@nestjs/common';

import { AgentAdapterRegistry } from '../../agents/services/agent-adapter.registry';
import { ModelsService } from '../../agents/services/models.service';
import { ResourceCardService } from '../../agents/services/resource-card.service';
import { resolveValidConfigDir } from '../../agents/utils/resolve-config-dir';
import { ProjectDao } from '../../projects/dao/project.dao';
import type { AgentKind } from '../../runs/runs.types';
import type { Team, TeamOverlay } from '../teams.types';
import {
  type ConfigDirSwap,
  configDirToken,
  profilesOf,
  swapConfigDirs,
  swapOverlayConfigDirs,
} from '../utils/config-dir-redaction';
import { underHome } from '../utils/under-home';

/** One CLI profile Geniro already knows. */
export interface CliProfile {
  agentKind: AgentKind;
  configDir: string;
  /** The user's name for it, else its folder's own name. */
  name: string;
}

export type CliProfileAnswer =
  { ok: true; profile: CliProfile } | CliProfileRefusal;

interface CliProfileRefusal {
  ok: false;
  code: string;
  message: string;
}

/**
 * The CLI profiles an agent may name for another agent: those the user named in
 * Settings and those a project runs on, which only the user's own press writes.
 * A board card is never a source: an agent writes a card's profile itself.
 */
@Injectable()
export class CliProfilesService {
  constructor(
    private readonly em: EntityManager,
    private readonly resources: ResourceCardService,
    private readonly projects: ProjectDao,
    private readonly adapters: AgentAdapterRegistry,
    private readonly models: ModelsService,
  ) {}

  /** Every known profile, the user's own names first, one entry per CLI and folder. */
  async list(): Promise<CliProfile[]> {
    const named = this.resources.configProfiles();
    const projects = await this.projects.listAll(this.em.fork());
    const known = new Map<string, CliProfile>();
    const add = (agentKind: AgentKind, configDir: string): void => {
      const key = `${agentKind}\n${folderOf(configDir)}`;
      if (!known.has(key)) {
        known.set(key, { agentKind, configDir, name: this.nameOf(configDir) });
      }
    };
    for (const { agentKind, configDir } of named) {
      add(agentKind, configDir);
    }
    for (const { agentKind, configDir } of projects) {
      if (
        agentKind !== null &&
        configDir !== null &&
        !named.some((profile) => sameFolder(profile.configDir, configDir))
      ) {
        add(agentKind, configDir);
      }
    }
    return [...known.values()];
  }

  private nameOf(configDir: string): string {
    return this.resources.profileName(configDir);
  }

  /**
   * What a card calls a profile, for the person deciding on it: the user's name
   * for it, with its folder beside a name two profiles share; a folder nobody
   * named is shown as that folder, never under its last part alone.
   */
  cardNameOf(configDir: string): string {
    const profiles = this.resources.configProfiles();
    const named = profiles.find((profile) =>
      sameFolder(profile.configDir, configDir),
    );
    const folder = underHome(configDir);
    if (named === undefined) {
      return `${folder} (unnamed)`;
    }
    const shared = profiles.some(
      (profile) =>
        profile.name.trim().toLowerCase() === named.name.trim().toLowerCase() &&
        !sameFolder(profile.configDir, configDir),
    );
    return shared ? `${named.name} (${folder})` : named.name;
  }

  /**
   * `team` with the folder behind every `configDir` it names: a profile one of
   * the `recorded` teams already runs an agent of that CLI on, else a known
   * one. Anything else refuses the team.
   */
  resolveTeam(
    team: Team,
    recorded: readonly Team[],
  ): Promise<{ ok: true; value: Team } | CliProfileRefusal> {
    return this.resolve((swap) => swapConfigDirs(team, swap), recorded);
  }

  /** {@link resolveTeam} for a project's overlay of `team`. */
  resolveOverlay(
    overlay: TeamOverlay,
    team: Team,
    recorded: readonly Team[],
  ): Promise<{ ok: true; value: TeamOverlay } | CliProfileRefusal> {
    return this.resolve(
      (swap) => swapOverlayConfigDirs(overlay, team, swap),
      recorded,
    );
  }

  private async resolve<T>(
    swapped: (swap: ConfigDirSwap) => T,
    recorded: readonly Team[],
  ): Promise<{ ok: true; value: T } | CliProfileRefusal> {
    const asked: { agent: AgentKind | null; configDir: string }[] = [];
    swapped((agent, configDir) => {
      asked.push({ agent, configDir });
      return configDir;
    });
    const kept = recorded.flatMap(profilesOf);
    const folders = new Map<string, string>();
    for (const { agent, configDir } of asked) {
      const held = kept.find(
        ({ path, agent: cli }) =>
          cli === agent &&
          (configDirToken(path) === configDir || sameFolder(path, configDir)),
      );
      if (held !== undefined) {
        folders.set(keyOf(agent, configDir), held.path);
        continue;
      }
      const found =
        agent === null
          ? unknownProfile(configDir)
          : await this.find(agent, configDir);
      if (!found.ok) {
        // The folder may come from the file, not from the agent that asked.
        return {
          ...found,
          message: found.message
            .split(configDir)
            .join(
              kept.some(({ path }) => path === configDir)
                ? configDirToken(configDir)
                : configDir,
            ),
        };
      }
      folders.set(keyOf(agent, configDir), found.profile.configDir);
    }
    return {
      ok: true,
      value: swapped(
        (agent, configDir) => folders.get(keyOf(agent, configDir)) ?? configDir,
      ),
    };
  }

  /**
   * Whether `model` is one the profile an agent would run on offers
   * (`configDir` null: the CLI's default one). Refused only on a KNOWN
   * mismatch: that profile's own listing leaves the model out while another
   * profile's lists it, so a model no listing names — an alias, a release the
   * listing lags behind — is never turned away here. The refusal names the
   * profiles that do offer it, as the `configDir` an agent would pass.
   * `defaultReachable`: leaving `configDir` out lands on the CLI's default
   * profile, which a chat on a profile of its own does not do.
   */
  async modelFit(
    agentKind: AgentKind,
    model: string,
    configDir: string | null,
    defaultReachable: boolean,
  ): Promise<{ ok: true } | CliProfileRefusal> {
    if (model.startsWith('ollama/')) {
      return { ok: true };
    }
    const offered = async (folder: string | null): Promise<boolean | null> => {
      try {
        const listed = await this.models.list(agentKind, folder);
        return listed.length === 0
          ? null
          : listed.some(
              ({ id, unavailableReason }) =>
                id === model && unavailableReason === undefined,
            );
      } catch {
        return null;
      }
    };
    if ((await offered(configDir)) !== false) {
      return { ok: true };
    }
    const others = (await this.list()).filter(
      (profile) =>
        profile.agentKind === agentKind &&
        (configDir === null || !sameFolder(profile.configDir, configDir)),
    );
    const [defaultOffers, ...othersOffer] = await Promise.all([
      configDir !== null && defaultReachable
        ? offered(null)
        : Promise.resolve(null),
      ...others.map(({ configDir: folder }) => offered(folder)),
    ]);
    const offering = [
      ...(defaultOffers === true
        ? ["the CLI's default profile — leave configDir out"]
        : []),
      ...others.flatMap((profile, at) =>
        othersOffer[at] === true
          ? [
              `"${profile.name}" — configDir ${configDirToken(profile.configDir)}`,
            ]
          : [],
      ),
    ];
    if (offering.length === 0) {
      return { ok: true };
    }
    const cli = this.adapters.for(agentKind).getConfig().identity.displayName;
    const where =
      configDir === null
        ? `the default ${cli} profile`
        : `the profile "${this.nameOf(configDir)}"`;
    return refused(
      'model_unavailable_for_profile',
      `the model "${model}" is not offered by ${where}; ${cli} profiles that offer it: ${offering.join('; ')}. Name one of them as configDir, or pick another model`,
    );
  }

  /** The known profile `agentKind` runs on when an agent names `value`: its token or its folder. */
  async find(agentKind: AgentKind, value: string): Promise<CliProfileAnswer> {
    const wanted = value.trim();
    const named = (await this.list()).filter(
      ({ configDir }) =>
        configDirToken(configDir) === wanted || sameFolder(configDir, wanted),
    );
    const cli = this.adapters.for(agentKind).getConfig();
    const profile = named.find((known) => known.agentKind === agentKind);
    if (profile === undefined) {
      const other = named[0];
      return other === undefined
        ? unknownProfile(wanted)
        : refused(
            'CONFIG_DIR_OTHER_CLI',
            `the profile "${other.name}" belongs to ${this.adapters.for(other.agentKind).getConfig().identity.displayName}, and this agent runs ${cli.identity.displayName}: leave configDir out or name one of its own`,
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

function sameFolder(one: string, other: string): boolean {
  return folderOf(one) === folderOf(other);
}

function keyOf(agent: AgentKind | null, configDir: string): string {
  return `${agent ?? ''}\n${configDir}`;
}

function unknownProfile(configDir: string): CliProfileRefusal {
  return refused(
    'CONFIG_DIR_UNKNOWN',
    `configDir "${configDir}" is no CLI profile Geniro knows: pass one board_vocabulary lists under \`profiles\`, or leave it out; the user adds a new one in Settings → Agents`,
  );
}

function refused(code: string, message: string): CliProfileRefusal {
  return { ok: false, code, message };
}
