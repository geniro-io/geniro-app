import type { TeamMember } from '../../teams/teams.types';
import { changedMember, settingsAsleep } from '../../teams/utils/team-overlay';
import {
  type AgentDefinition,
  isBasedAgent,
  type OwnAgentDefinition,
  type SavedAgent,
  type SavedAgentChanges,
} from '../agent-library.types';
import type { LibraryEntry } from './library-scope';

export function entryOf(id: string, definition: AgentDefinition): LibraryEntry {
  return {
    id,
    name: definition.name,
    projectId: definition.project ?? null,
    basedOn: isBasedAgent(definition) ? definition.basedOn : null,
    insteadOf: isBasedAgent(definition) ? null : (definition.insteadOf ?? null),
  };
}

export function agentPartOf(definition: OwnAgentDefinition): SavedAgent {
  const {
    project: _project,
    callable: _callable,
    location: _location,
    insteadOf: _insteadOf,
    ...agent
  } = definition;
  return agent;
}

/** An agent based on `base`: its base with its own differences laid over. */
export function basedAgent(
  base: SavedAgent,
  name: string,
  changes: SavedAgentChanges,
): { agent: SavedAgent; settingsAsleep: boolean } {
  const {
    role,
    character,
    avatar,
    commitEmail,
    callable: _callable,
    location: _location,
    ...run
  } = changes;
  const { id: _id, ...laid } = changedMember({ id: 'agent', ...base }, run);
  return {
    agent: {
      ...laid,
      name,
      ...(role === undefined ? {} : { role }),
      ...(character === undefined ? {} : { character }),
      ...(avatar === undefined ? {} : { avatar }),
      ...(commitEmail === undefined ? {} : { commitEmail }),
    },
    settingsAsleep: settingsAsleep(run, base.agent),
  };
}

export function memberFrom(agent: SavedAgent, id: string): TeamMember {
  return { id, ...agent };
}
