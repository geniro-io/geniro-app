import { Injectable } from '@nestjs/common';
import { BaseException } from '@packages/common';

import { AgentLibraryStore } from '../../agent-library/services/agent-library-store.service';
import { lookUpNamed } from '../../agent-library/utils/library-scope';
import type { StartRunsAs, StartThreadInput } from '../../agents/chat.types';
import { AgentAdapterRegistry } from '../../agents/services/agent-adapter.registry';
import type { Project } from '../../projects/entity/project.entity';
import type { AgentKind } from '../../runs/runs.types';
import {
  AUTOPILOT_APPROVAL,
  resolveRunTarget,
} from '../../tasks/utils/run-target';
import { projectLevel } from '../../tasks/utils/worker';
import { TeamOverlayService } from '../../teams/services/team-overlay.service';
import type { Team } from '../../teams/teams.types';

/** What a request to start a thread stores as its worker: the ids found, never the words the agent wrote. */
export interface StartTarget {
  agentKind: AgentKind | null;
  teamSlug: string | null;
  agentId: string | null;
}

export type StartWorker =
  | { status: 'found'; target: StartTarget; runsAs: StartRunsAs }
  | { status: 'refused'; code: string; reason: string };

const NOBODY: StartTarget = { agentKind: null, teamSlug: null, agentId: null };

function refused(code: string, reason: string): StartWorker {
  return { status: 'refused', code, reason };
}

function reasonOf(error: unknown): string {
  if (error instanceof BaseException) {
    return error.message;
  }
  throw error;
}

/** The one approval mode of every member, or null when they differ. */
function sharedApproval(team: Team): string | null {
  const modes = new Set(team.members.map((member) => member.approval));
  return modes.size === 1 ? [...modes][0]! : null;
}

/**
 * Who would work a thread a chat asks to start, found before anything is
 * written or shown: a name nothing answers to is the agent's to correct, never
 * a failed start the user has approved.
 */
@Injectable()
export class StartWorkerService {
  constructor(
    private readonly agents: AgentLibraryStore,
    private readonly teams: TeamOverlayService,
    private readonly adapters: AgentAdapterRegistry,
  ) {}

  async find(project: Project, input: StartThreadInput): Promise<StartWorker> {
    const agent = input.agent?.trim() ?? '';
    const team = input.team?.trim() ?? '';
    const saved = input.saved_agent?.trim() ?? '';
    const named = [agent, team, saved].filter((name) => name !== '');
    if (named.length > 1) {
      return refused(
        'ONE_WORKER',
        'name one worker: `agent` for a CLI alone, `team`, or `saved_agent`',
      );
    }
    if (saved !== '') {
      return this.savedAgent(saved, project, input.card);
    }
    if (team !== '') {
      return this.team(team, project, input.card, false);
    }
    if (agent !== '') {
      return this.cli(agent);
    }
    const own = resolveRunTarget([projectLevel(project)]);
    switch (own.kind) {
      case 'saved-agent':
        return this.agentById(own.agentId, project, input.card, true);
      case 'team':
        return this.team(own.teamSlug, project, input.card, true);
      case 'agent':
        return this.cli(own.agentKind);
      case 'problem':
        return refused(
          'NO_WORKER',
          `${project.name} has no agent of its own, so name one: \`saved_agent\` (list_agents), \`team\`, or \`agent\` for a CLI alone`,
        );
    }
  }

  private async savedAgent(
    named: string,
    project: Project,
    card: boolean,
  ): Promise<StartWorker> {
    const found = lookUpNamed(
      this.agents.entriesOf(await this.agents.files()),
      named,
      project.id,
      project.agentId,
    );
    switch (found.kind) {
      case 'missing':
        return refused(
          'UNKNOWN_AGENT',
          found.alike.length === 0
            ? `there is no saved agent '${named}' — list_agents names those there are`
            : `there is no saved agent '${named}'. Close to it: ${found.alike.map(({ id, name }) => `${name} (${id})`).join(', ')}. list_agents names them all`,
        );
      case 'several':
        return refused(
          'AMBIGUOUS_AGENT',
          `'${named}' could be any of ${found.entries.map(({ id, name }) => `${name} (${id})`).join(', ')} — name one by its handle`,
        );
      case 'elsewhere':
        return refused(
          'AGENT_ELSEWHERE',
          `${found.entry.name} lives in another project and works in that one alone`,
        );
      case 'found':
        return this.agentById(found.id, project, card, false);
    }
  }

  private async agentById(
    agentId: string,
    project: Project,
    card: boolean,
    byDefault: boolean,
  ): Promise<StartWorker> {
    try {
      const alone = await this.teams.agentAlone(agentId, project.id);
      const member = alone.team.members[0]!;
      return {
        status: 'found',
        target: { ...NOBODY, agentId: alone.agentId },
        runsAs: {
          kind: 'agent',
          id: alone.agentId,
          name: member.name,
          byDefault,
          model: member.model ?? null,
          members: null,
          approval: card ? AUTOPILOT_APPROVAL : member.approval,
        },
      };
    } catch (error) {
      return refused('AGENT_CANNOT_RUN', `${reasonOf(error)} Tell the user.`);
    }
  }

  private async team(
    named: string,
    project: Project,
    card: boolean,
    byDefault: boolean,
  ): Promise<StartWorker> {
    const wanted = named.toLowerCase();
    const listed = await this.teams.list();
    const entry =
      listed.find(({ slug }) => slug.toLowerCase() === wanted) ??
      listed.find(({ name }) => name.toLowerCase() === wanted);
    const slug = entry?.slug ?? named;
    try {
      const { team, overlay } = await this.teams.effectiveBySlug(
        slug,
        project.id,
      );
      return {
        status: 'found',
        target: { ...NOBODY, teamSlug: slug },
        runsAs: {
          kind: 'team',
          id: slug,
          name: overlay?.name ?? team.name,
          byDefault,
          model: null,
          members: team.members.length,
          approval: card ? AUTOPILOT_APPROVAL : sharedApproval(team),
        },
      };
    } catch (error) {
      return refused(
        'UNKNOWN_TEAM',
        `${reasonOf(error)} read_teams names the teams there are`,
      );
    }
  }

  private cli(named: string): StartWorker {
    const wanted = named.toLowerCase();
    const known = [...this.adapters.all()].map(([kind, adapter]) => ({
      kind,
      name: adapter.getConfig().identity.shortName,
    }));
    const found = known.find(
      ({ kind, name }) => kind === wanted || name.toLowerCase() === wanted,
    );
    return found === undefined
      ? refused(
          'UNKNOWN_CLI',
          `there is no CLI '${named}' — \`agent\` takes one of ${known.map(({ kind }) => kind).join(', ')}; a saved agent goes in \`saved_agent\``,
        )
      : {
          status: 'found',
          target: { ...NOBODY, agentKind: found.kind },
          runsAs: {
            kind: 'cli',
            id: found.kind,
            name: found.name,
            byDefault: false,
            model: null,
            members: null,
            approval: null,
          },
        };
  }
}
