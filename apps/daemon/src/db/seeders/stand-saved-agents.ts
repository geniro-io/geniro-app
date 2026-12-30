import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import type { EntityManager } from '@mikro-orm/sqlite';

import type { AgentDefinition } from '../../v1/agent-library/agent-library.types';
import {
  AGENT_SUFFIX,
  AGENTS_DIR_NAME,
} from '../../v1/agent-library/agent-library.types';
import { serializeAgentYaml } from '../../v1/agent-library/utils/saved-agent-yaml';
import { AgentKind } from '../../v1/runs/runs.types';
import type {
  ApprovalMode,
  BasedTeamDefinition,
  InstructionBlock,
  OwnTeamDefinition,
  TeamStage,
} from '../../v1/teams/teams.types';
import {
  serializeBasedTeam,
  serializeOwnTeam,
} from '../../v1/teams/utils/team-definition';
import {
  type BoardCard,
  standProjectFolder,
  updateStandSettings,
  writeBoardCard,
  writeBoardProject,
} from './stand-seed-helpers';

const PROJECTS = [
  { key: 'acme-web', name: 'acme-web', taskKey: 'WEB', team: 'dev-team-web' },
  { key: 'acme-api', name: 'acme-api', taskKey: 'API', team: 'dev-team-api' },
  { key: 'acme-ios', name: 'acme-ios', taskKey: 'IOS', team: 'dev-team-ios' },
  {
    key: 'acme-docs',
    name: 'Handbook of the acme platform team',
    taskKey: 'DOC',
    team: 'dev-team-docs',
  },
] as const;

const auto: ApprovalMode = 'auto';
const ask: ApprovalMode = 'ask';

function agentsOf(web: string, api: string): Record<string, AgentDefinition> {
  return {
    ada: {
      name: 'Ada · Planner',
      agent: AgentKind.Claude,
      model: 'claude-opus-5-5',
      effort: 'high',
      approval: auto,
      pool: [
        { agent: AgentKind.Claude, model: 'claude-sonnet-5-6' },
        { agent: AgentKind.Codex, model: 'gpt-5.5' },
      ],
      role: 'Leads the task: breaks it down, keeps the plan and tells you when it is done.',
      instructions:
        'Write the plan before anyone builds. Hand each part to the agent whose role it is, and report back in plain words.',
      character: 'Calm and precise; asks one question at a time.',
      callable: false,
    },
    linus: {
      name: 'Linus · Builder',
      agent: AgentKind.Codex,
      model: 'gpt-5.5',
      effort: 'high',
      approval: auto,
      pool: [{ agent: AgentKind.Claude, model: 'claude-sonnet-5-6' }],
      role: 'Implements the plan in small steps.',
      instructions:
        'Keep each change small. Run the tests before you hand it over.',
      callable: false,
    },
    grace: {
      name: 'Grace · Reviewer',
      agent: AgentKind.Claude,
      model: 'claude-opus-5-5',
      effort: 'high',
      approval: ask,
      role: 'Reviews a diff or a branch and reports findings by severity.',
      instructions:
        'Read the whole diff first. Report only what you can prove, most severe first.',
      character: 'Terse and exact.',
      callable: true,
    },
    margaret: {
      name: 'Margaret · Tester',
      agent: AgentKind.Codex,
      model: 'gpt-5.6-sol',
      effort: 'medium',
      approval: auto,
      role: 'Writes the tests that pin the behaviour.',
      instructions: 'Write the failing test first.',
      callable: false,
    },
    rosa: {
      name: 'Rosa · Researcher',
      agent: AgentKind.Claude,
      model: 'claude-sonnet-5-6',
      effort: 'high',
      approval: ask,
      pool: [{ agent: AgentKind.Codex, model: 'gpt-5.5' }],
      role: 'Finds the answer in primary sources and cites them.',
      instructions:
        'Start from the official documentation. Say what you could not check.',
      character: 'Curious, short sentences.',
      callable: true,
    },
    'rosa-web': {
      name: 'Rosa · acme-web',
      project: web,
      basedOn: 'rosa',
      changes: {
        settings: { model: 'claude-opus-5-5' },
        extraInstructions: 'Our sources are listed in SOURCES.md. Start there.',
      },
    },
    iris: {
      name: 'Iris · Accessibility checker',
      project: web,
      agent: AgentKind.Claude,
      model: 'claude-sonnet-5-6',
      effort: 'medium',
      approval: ask,
      role: 'Walks a screen by keyboard and screen reader and lists what blocks a person.',
      instructions: 'Follow the checklist in Knowledge.',
      callable: false,
    },
    otto: {
      name: 'Otto · Migration writer',
      project: api,
      agent: AgentKind.Codex,
      model: 'gpt-5.5',
      effort: 'high',
      approval: ask,
      role: 'Writes database migrations and their rollback.',
      instructions: 'Every migration has a rollback you ran.',
      callable: false,
    },
  };
}

const BLOCKS: InstructionBlock[] = [
  {
    id: 'house-style',
    title: 'House style',
    text: 'Prefer short sentences. Cite the files you changed.',
    audience: 'everyone',
  },
  {
    id: 'delivery',
    title: 'Delivery',
    text: 'Open a draft pull request. Never merge without the user.',
    audience: ['ada', 'linus'],
  },
  {
    id: 'review',
    title: 'What a review checks',
    text: 'Correctness first, then names, then tests. Style is the linter’s job.',
    audience: ['ada', 'grace'],
  },
];

const STAGES: TeamStage[] = [
  { id: 'plan', title: 'Plan', goal: 'The plan is agreed.', next: ['build'] },
  { id: 'build', title: 'Build', goal: 'The change is done.', next: ['test'] },
  { id: 'test', title: 'Test', goal: 'The tests pass.', next: ['review'] },
  { id: 'review', title: 'Review', goal: 'No open findings.' },
];

function ownTeams(api: string): Record<string, OwnTeamDefinition> {
  return {
    'dev-team': {
      name: 'Dev Team',
      description:
        'Plans, builds, tests and reviews a change from one message.',
      lead: 'ada',
      members: ['ada', 'linus', 'grace', 'margaret'].map((id) => ({
        id,
        uses: id,
      })),
      instructionBlocks: BLOCKS,
      stages: STAGES,
    },
    'docs-desk': {
      name: 'Docs Desk',
      description: 'Researches a topic and writes the page about it.',
      lead: 'rosa',
      members: [
        { id: 'rosa', uses: 'rosa' },
        { id: 'grace', uses: 'grace' },
      ],
      instructionBlocks: [
        {
          id: 'tone',
          title: 'Tone',
          text: 'Plain words, active verbs.',
          audience: 'everyone',
        },
      ],
    },
    'release-crew': {
      name: 'Release crew',
      project: api,
      description: 'Cuts a release of the API and writes its migration.',
      lead: 'linus',
      members: [
        { id: 'linus', uses: 'linus' },
        { id: 'otto', uses: 'otto' },
      ],
      instructionBlocks: [],
    },
  };
}

function basedTeams(
  [web, api, ios, docs]: readonly string[],
  accountIn: (name: string) => string,
): Record<string, BasedTeamDefinition> {
  const ownAccount = {
    settings: { configDir: accountIn('client') },
    pool: [
      { agent: AgentKind.Claude, configDir: accountIn('reserve') },
      { agent: AgentKind.Codex, model: 'gpt-5.5' },
    ],
  };
  return {
    'dev-team-web': {
      name: 'Dev Team · acme-web',
      project: web,
      basedOn: 'dev-team',
      changes: {
        add: [{ id: 'iris', uses: 'iris' }],
        members: {
          grace: {
            settings: { model: 'claude-sonnet-5-6' },
            extraInstructions: 'Check every screen at 390 px too.',
          },
        },
      },
    },
    'dev-team-ios': {
      name: 'Dev Team · acme-ios',
      project: ios,
      basedOn: 'dev-team',
      changes: {
        members: {
          ada: ownAccount,
          linus: ownAccount,
          grace: ownAccount,
          margaret: {
            settings: {
              agent: AgentKind.Claude,
              model: 'claude-sonnet-5-6',
              effort: 'low',
            },
          },
        },
        blocksOff: ['delivery'],
        instructionBlocks: [
          'Build on a simulator first',
          'Screenshots of every size the App Store asks for',
          'Localised strings',
          'Release notes for testers',
          'Accessibility labels',
          'Crash reports',
        ].map((title, at) => ({
          id: `ios-${at + 1}`,
          title,
          text: `${title}: follow the checklist in the repository.`,
          audience: at % 2 === 0 ? ('everyone' as const) : ['ada', 'linus'],
        })),
      },
    },
    'dev-team-docs': {
      name: 'Night editors',
      project: docs,
      basedOn: 'dev-team',
      changes: {},
    },
    'dev-team-api': {
      name: 'Dev Team · acme-api',
      project: api,
      basedOn: 'dev-team',
      changes: {
        without: ['margaret'],
        members: {
          ada: {
            settings: { model: 'claude-fable-5-2' },
            extraInstructions: 'The release calendar lives in RELEASES.md.',
          },
        },
        blockTexts: {
          review: {
            title: 'What a review checks',
            text: 'Correctness first, then the migration and its rollback. Names and style come last.',
            audience: ['ada', 'grace'],
          },
        },
        instructionBlocks: [
          {
            id: 'release-rules',
            title: 'Release rules',
            text: 'Never touch the schema on a Friday. Every migration has a rollback you ran.',
            audience: ['ada', 'linus'],
          },
        ],
      },
    },
  };
}

const CARDS: readonly BoardCard[] = [
  {
    key: 'saved-agents-keyboard',
    number: 1,
    title: 'Walk the checkout by keyboard',
    status: 'todo',
    unstarted: true,
    agentId: 'iris',
  },
  {
    key: 'saved-agents-search',
    number: 2,
    title: 'Search suggestions as you type',
    status: 'todo',
    unstarted: true,
    teamSlug: 'docs-desk',
  },
];

/**
 * Agents, teams made of them and four projects each running on a team of its
 * own based on the shared one, with cards and run configurations that name them.
 */
export function writeSavedAgents(
  em: EntityManager,
  _cwd: string,
  userDataDir: string,
): void {
  const projects = PROJECTS.map(({ key, name, taskKey, team }) =>
    writeBoardProject(
      em,
      {
        key: `saved-agents-${key}`,
        name,
        taskKey,
        folder: standProjectFolder(userDataDir, key),
        taskCounter: 10,
        teamSlug: team,
        autopilotEnabled: false,
      },
      new Date(),
    ),
  );
  const [web, api] = projects;
  for (const card of CARDS) {
    writeBoardCard(em, web!, card, new Date());
  }

  const agents = join(userDataDir, AGENTS_DIR_NAME);
  mkdirSync(agents, { recursive: true });
  for (const [id, agent] of Object.entries(agentsOf(web!.id, api!.id))) {
    writeFileSync(
      join(agents, `${id}${AGENT_SUFFIX}`),
      serializeAgentYaml(agent),
    );
  }
  for (const account of ['client', 'reserve']) {
    mkdirSync(join(userDataDir, 'accounts', account), { recursive: true });
  }
  const teams = join(userDataDir, 'teams');
  mkdirSync(teams, { recursive: true });
  for (const [slug, team] of Object.entries(ownTeams(api!.id))) {
    writeFileSync(join(teams, `${slug}.team.yaml`), serializeOwnTeam(team));
  }
  for (const [slug, team] of Object.entries(
    basedTeams(
      projects.map(({ id }) => id),
      (name) => join(userDataDir, 'accounts', name),
    ),
  )) {
    writeFileSync(join(teams, `${slug}.team.yaml`), serializeBasedTeam(team));
  }

  const config = {
    cwd: web!.folder,
    branch: null,
    model: null,
    effort: null,
    contextWindow: null,
    modelParameters: {},
    approval: null,
    configDir: null,
    projectId: web!.id,
  };
  updateStandSettings(userDataDir, (settings) => ({
    ...settings,
    runConfigs: [
      {
        ...config,
        id: 'stand-daily-review',
        name: 'Daily review',
        target: 'agent:grace',
        prompt:
          'Review everything merged since yesterday. List the findings by severity, with the file and line.',
      },
      {
        ...config,
        id: 'stand-project-worker',
        name: 'Team, clean main',
        target: 'project',
      },
    ],
  }));
}
