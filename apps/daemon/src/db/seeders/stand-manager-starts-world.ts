import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import type { EntityManager } from '@mikro-orm/sqlite';

import type { AgentDefinition } from '../../v1/agent-library/agent-library.types';
import {
  AGENT_SUFFIX,
  AGENTS_DIR_NAME,
} from '../../v1/agent-library/agent-library.types';
import { serializeAgentYaml } from '../../v1/agent-library/utils/saved-agent-yaml';
import type { StartRunsAs } from '../../v1/agents/chat.types';
import type { Project } from '../../v1/projects/entity/project.entity';
import { AgentKind } from '../../v1/runs/runs.types';
import { type Team, TeamSchema } from '../../v1/teams/teams.types';
import { standProjectFolder, writeBoardProject } from './stand-seed-helpers';

export const SHOP_TEAM_SLUG = 'shop-dev-team';

export const SHOP_TEAM: Team = TeamSchema.parse({
  name: 'Dev Team',
  members: [
    { id: 'lead', name: 'Lead', role: 'Plans the work and reports it' },
    { id: 'builder', name: 'Builder', role: 'Builds the change' },
    { id: 'tester', name: 'Tester', role: 'Checks it in the browser' },
  ].map((member) => ({ ...member, agent: 'claude', approval: 'auto' })),
  triggers: [{ kind: 'first-message', member: 'lead' }],
  instructionBlocks: [],
});

/** Sixty characters, the longest name a row has to hold. */
export const LONG_AGENT_NAME =
  'Marguerite · Accessibility, Localisation and Release Auditor';

interface SavedAgent {
  name: string;
  model: string;
  approval: 'ask' | 'auto';
  role: string;
}

export const SAVED_AGENTS = {
  grace: {
    name: 'Grace · Reviewer',
    model: 'claude-opus-5-5',
    approval: 'ask',
    role: 'Reviews a change and reports findings by severity.',
  },
  ada: {
    name: 'Ada',
    model: 'claude-sonnet-5-6',
    approval: 'auto',
    role: 'Writes and checks the words a customer reads.',
  },
  linus: {
    name: 'Linus',
    model: 'claude-sonnet-5-6',
    approval: 'auto',
    role: 'Builds the change in small steps.',
  },
  marie: {
    name: 'Marie',
    model: 'claude-haiku-4-5',
    approval: 'auto',
    role: 'Does the chores: images, translations and checks.',
  },
  marguerite: {
    name: LONG_AGENT_NAME,
    model: 'claude-sonnet-5-6',
    approval: 'ask',
    role: 'Audits a release for accessibility and language.',
  },
} satisfies Record<string, SavedAgent>;

export type SavedAgentId = keyof typeof SAVED_AGENTS;

/** Billing's own worker, as its project names it. */
const BILLING_AGENT: SavedAgentId = 'linus';

/** Who works a thread, as the start_thread call names it: nobody is the project's own worker. */
export type Worker =
  | { savedAgent: SavedAgentId; argument: string }
  | { projectDefault: ProjectKey };

export function runsAsOf(worker: Worker): StartRunsAs {
  if ('projectDefault' in worker && worker.projectDefault === 'shop') {
    return {
      kind: 'team',
      id: SHOP_TEAM_SLUG,
      name: SHOP_TEAM.name,
      byDefault: true,
      model: null,
      members: SHOP_TEAM.members.length,
      approval: 'auto',
    };
  }
  const id = 'savedAgent' in worker ? worker.savedAgent : BILLING_AGENT;
  const agent = SAVED_AGENTS[id];
  return {
    kind: 'agent',
    id,
    name: agent.name,
    byDefault: 'projectDefault' in worker,
    model: agent.model,
    members: null,
    approval: agent.approval,
  };
}

/** A CLI alone, as a chat the user started runs. */
export const PLAIN_CLAUDE: StartRunsAs = {
  kind: 'cli',
  id: AgentKind.Claude,
  name: 'Claude Code',
  byDefault: true,
  model: null,
  members: null,
  approval: null,
};

export type ProjectKey = 'shop' | 'billing';

export type ManagerProjects = Record<ProjectKey, Project>;

/** The two projects and the saved agents every manager-starts scenario has; the team is saved after the flush. */
export function writeManagerWorld(
  em: EntityManager,
  userDataDir: string,
): ManagerProjects {
  const at = new Date();
  const projectOf = (
    key: ProjectKey,
    name: string,
    taskKey: string,
    worker: { teamSlug: string } | { agentId: string },
  ): Project =>
    writeBoardProject(
      em,
      {
        key: `manager-${key}`,
        name,
        taskKey,
        folder: standProjectFolder(userDataDir, `manager-${key}`),
        taskCounter: 0,
        ...worker,
        autopilotEnabled: false,
      },
      at,
    );
  writeSavedAgentFiles(userDataDir);
  return {
    shop: projectOf('shop', 'Shop website', 'SHOP', {
      teamSlug: SHOP_TEAM_SLUG,
    }),
    billing: projectOf('billing', 'Billing', 'BILL', {
      agentId: BILLING_AGENT,
    }),
  };
}

function writeSavedAgentFiles(userDataDir: string): void {
  const dir = join(userDataDir, AGENTS_DIR_NAME);
  mkdirSync(dir, { recursive: true });
  for (const [id, agent] of Object.entries(SAVED_AGENTS)) {
    const definition: AgentDefinition = {
      name: agent.name,
      agent: AgentKind.Claude,
      model: agent.model,
      approval: agent.approval,
      role: agent.role,
      instructions: agent.role,
      callable: false,
    };
    writeFileSync(
      join(dir, `${id}${AGENT_SUFFIX}`),
      serializeAgentYaml(definition),
    );
  }
}
