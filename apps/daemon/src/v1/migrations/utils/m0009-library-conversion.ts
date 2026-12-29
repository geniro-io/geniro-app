import {
  AGENT_SUFFIX,
  type AgentDefinition,
  type AgentLibraryMigrationReport,
  AGENTS_DIR_NAME,
  type OwnAgentDefinition,
  OwnAgentDefinitionSchema,
} from '../../agent-library/agent-library.types';
import { brokenEntry } from '../../agent-library/utils/library-scope';
import { agentPartOf } from '../../agent-library/utils/saved-agent-resolve';
import {
  parseAgentYaml,
  serializeAgentYaml,
} from '../../agent-library/utils/saved-agent-yaml';
import {
  CHAT_DEFAULT_APPROVAL,
  SINGLE_AGENT_NODE,
} from '../../agents/chat.types';
import {
  type BasedTeamDefinition,
  MAX_MEMBER_NAME_LENGTH,
  type OwnTeamDefinition,
  type Team,
  TEAM_SLUG_MAX_LENGTH,
  type TeamOverlay,
} from '../../teams/teams.types';
import {
  compactTeamChanges,
  parseTeamDefinition,
  serializeBasedTeam,
  serializeOwnTeam,
  type TeamDocument,
} from '../../teams/utils/team-definition';
import { TEAM_SUFFIX } from '../../teams/utils/team-library-paths';
import { applyTeamOverlay, withForAgent } from '../../teams/utils/team-overlay';
import { parseTeamOverlayYaml } from '../../teams/utils/team-overlay-yaml';
import {
  ledTeam,
  resolveBasedTeam,
  type ResolvedTeam,
  resolveOwnTeam,
} from '../../teams/utils/team-resolve';
import { triggerMemberId } from '../../teams/utils/team-roster';
import { isReservedTeamSlug } from '../../teams/utils/team-slug';
import { sameJson } from '../../teams/utils/team-split';

/** A project's default worker and launch settings as the version before saved agents kept them. */
export interface ProjectBefore {
  id: string;
  name: string;
  teamSlug: string | null;
  agentKind: string | null;
  model: string | null;
  effort: string | null;
  contextWindow: string | null;
  modelParameters: Record<string, string>;
  approval: string | null;
  configDir: string | null;
}

export interface LibraryBefore {
  teams: { slug: string; source: string | null; reason?: string }[];
  /** `source` is null for a file that could not be opened. */
  overlays: {
    slug: string;
    projectId: string;
    source: string | null;
    reason?: string;
  }[];
  projects: ProjectBefore[];
  /** Agent files already there, whose names are taken. */
  agentIds: string[];
}

export interface BasedTeamMade {
  slug: string;
  name: string;
  basedOn: string;
  projectId: string;
}

export interface LibraryAfter {
  /** Paths under the data folder. */
  files: { path: string; content: string }[];
  based: BasedTeamMade[];
  projectAgents: { id: string; projectId: string; worker: boolean }[];
  report: Pick<
    AgentLibraryMigrationReport,
    'agents' | 'teams' | 'based' | 'projectAgents' | 'notApplied'
  >;
}

interface PlannedAgent {
  id: string;
  team: string;
  definition: OwnAgentDefinition;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function slugOf(text: string, fallback: string): string {
  return (
    text
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || fallback
  );
}

function freeName(
  wanted: string,
  max: number,
  taken: (name: string) => boolean,
): string {
  for (let attempt = 1; ; attempt += 1) {
    const suffix = attempt === 1 ? '' : `-${attempt}`;
    const name = `${wanted.slice(0, max - suffix.length).replace(/-+$/, '')}${suffix}`;
    if (!taken(name)) {
      return name;
    }
  }
}

/** Where two teams differ first, as a path in the file. */
function differsAt(before: unknown, after: unknown, path = ''): string | null {
  if (sameJson(before, after)) {
    return null;
  }
  if (
    before !== null &&
    after !== null &&
    typeof before === 'object' &&
    typeof after === 'object'
  ) {
    const from = before as Record<string, unknown>;
    const to = after as Record<string, unknown>;
    for (const key of new Set([...Object.keys(from), ...Object.keys(to)])) {
      const found = differsAt(
        from[key],
        to[key],
        path === '' ? key : `${path}.${key}`,
      );
      if (found !== null) {
        return found;
      }
    }
  }
  return path === '' ? '(root)' : path;
}

function assertSame(file: string, before: Team, after: Team): void {
  const at = differsAt(before, after);
  if (at !== null) {
    throw new Error(
      `${file} would not run as it does now: ${at} would change. Nothing was written.`,
    );
  }
}

/**
 * The library with each member as a saved agent and each project's differences
 * as a team based on the shared one, checked against what every team and
 * project runs before it. Works in memory only.
 */
export function convertLibrary(before: LibraryBefore): LibraryAfter {
  const report: LibraryAfter['report'] = {
    agents: [],
    teams: [],
    based: [],
    projectAgents: [],
    notApplied: [],
  };
  const agentIds = new Set(before.agentIds.map((id) => id.toLowerCase()));
  const agents: PlannedAgent[] = [];
  const written = new Map<string, OwnAgentDefinition>();
  const files: LibraryAfter['files'] = [];
  const projects = new Map(before.projects.map((entry) => [entry.id, entry]));

  const addAgent = (definition: OwnAgentDefinition, team: string): string => {
    const id = freeName(
      slugOf(definition.name, 'agent'),
      64,
      (name) => name === SINGLE_AGENT_NODE || agentIds.has(name),
    );
    agentIds.add(id);
    const planned = OwnAgentDefinitionSchema.parse(definition);
    agents.push({ id, team, definition: planned });
    const content = serializeAgentYaml(planned);
    const back: AgentDefinition = parseAgentYaml(content);
    if ('basedOn' in back || !sameJson(back, planned)) {
      throw new Error(
        `${AGENTS_DIR_NAME}/${id}${AGENT_SUFFIX} would not read back as it was written. Nothing was written.`,
      );
    }
    written.set(id, back);
    files.push({ path: `${AGENTS_DIR_NAME}/${id}${AGENT_SUFFIX}`, content });
    return id;
  };
  const agentOf = (id: string) => agentPartOf(written.get(id)!);

  /** The shared teams as they run now, by slug. */
  const teamsNow = new Map<string, { before: Team; after: ResolvedTeam }>();
  const slugs = new Set(before.teams.map(({ slug }) => slug.toLowerCase()));
  for (const { slug, source, reason } of before.teams) {
    const file = `teams/${slug}${TEAM_SUFFIX}`;
    let document: TeamDocument;
    try {
      if (source === null) {
        throw new Error(reason ?? 'it cannot be opened');
      }
      document = parseTeamDefinition(source);
    } catch (error) {
      report.notApplied.push({ what: file, reason: messageOf(error) });
      continue;
    }
    if (document.kind !== 'inline') {
      continue;
    }
    const { team, place } = document;
    const lead = triggerMemberId(team);
    if (lead === null) {
      report.notApplied.push({
        what: file,
        reason: 'it names nobody to take the first message',
      });
      continue;
    }
    const expected: Team = { ...team, members: [] };
    const taken = new Set<string>();
    const members: OwnTeamDefinition['members'] = [];
    for (const { id: memberId, ...agent } of team.members) {
      const same = agents.find(
        (planned) =>
          !taken.has(planned.id) && sameJson(planned.definition, agent),
      );
      let id = same?.id;
      let name = agent.name;
      if (id === undefined) {
        const clash = agents.some(
          (planned) =>
            planned.team !== slug &&
            planned.definition.name.toLowerCase() === agent.name.toLowerCase(),
        );
        const renamed = `${agent.name} (${team.name})`;
        if (clash && renamed.length <= MAX_MEMBER_NAME_LENGTH) {
          name = renamed;
        }
        id = addAgent({ ...agent, name }, slug);
        report.agents.push({ id, name, team: team.name });
      }
      taken.add(id);
      members.push({ id: memberId, uses: id });
      expected.members.push({ id: memberId, ...agent, name });
    }
    const { members: _members, triggers: _triggers, ...shell } = team;
    const definition: OwnTeamDefinition = {
      ...shell,
      ...place,
      lead,
      members,
    };
    const content = serializeOwnTeam(definition, source);
    const back = parseTeamDefinition(content);
    if (back.kind !== 'own') {
      throw new Error(`${file} would not read back as a team`);
    }
    const after = resolveOwnTeam(back.definition, agentOf);
    assertSame(file, expected, after.team);
    teamsNow.set(slug, { before: expected, after });
    files.push({ path: file, content });
    report.teams.push({ slug, name: team.name });
  }

  const based: BasedTeamMade[] = [];
  for (const overlay of before.overlays) {
    const project = projects.get(overlay.projectId);
    const base = teamsNow.get(overlay.slug);
    const baseSource = before.teams.find(({ slug }) => slug === overlay.slug);
    const baseName =
      base?.before.name ??
      brokenEntry(overlay.slug, baseSource?.source ?? '').name;
    const what = `What ${project?.name ?? 'a deleted project'} changed in ${baseName}`;
    let changes: TeamOverlay | null = null;
    let unread: string | undefined;
    try {
      if (overlay.source === null) {
        throw new Error(overlay.reason ?? 'the file cannot be opened');
      }
      changes = parseTeamOverlayYaml(overlay.source);
    } catch (error) {
      unread = messageOf(error);
    }
    if (
      changes !== null &&
      Object.keys(compactTeamChanges(changes)).length === 0
    ) {
      continue;
    }
    if (project === undefined) {
      report.notApplied.push({ what, reason: 'the project is deleted' });
      continue;
    }
    if (project.teamSlug !== overlay.slug) {
      report.notApplied.push({
        what,
        reason: `it was not in use: ${project.name} works on another default`,
      });
      continue;
    }
    if (!slugs.has(overlay.slug.toLowerCase())) {
      report.notApplied.push({ what, reason: 'the team is deleted' });
      continue;
    }
    if (unread !== undefined) {
      report.notApplied.push({ what, reason: unread });
    }
    const agentsBefore = new Map(
      base?.before.members.map((member) => [member.id, member.agent]),
    );
    const slug = freeName(
      `${overlay.slug}-${slugOf(project.name, 'project')}`,
      TEAM_SLUG_MAX_LENGTH,
      (name) => slugs.has(name.toLowerCase()) || isReservedTeamSlug(name),
    );
    slugs.add(slug.toLowerCase());
    const name = `${baseName} · ${project.name}`;
    const { members, ...rest } = changes ?? {};
    const definition: BasedTeamDefinition = {
      name,
      project: project.id,
      basedOn: overlay.slug,
      changes: {
        ...rest,
        ...(members === undefined
          ? {}
          : {
              members: Object.fromEntries(
                Object.entries(members).map(([id, change]) => {
                  const agent = agentsBefore.get(id);
                  return [
                    id,
                    agent === undefined
                      ? change
                      : withForAgent(change, undefined, agent),
                  ];
                }),
              ),
            }),
      },
      ...(unread === undefined ? {} : { unread }),
    };
    const content = serializeBasedTeam(definition);
    const file = `teams/${slug}${TEAM_SUFFIX}`;
    const back = parseTeamDefinition(content);
    if (back.kind !== 'based') {
      throw new Error(`${file} would not read back as a team`);
    }
    if (base !== undefined && changes !== null) {
      const now = attempt(
        () =>
          applyTeamOverlay(base.before, changes, `project:${project.id}`).team,
      );
      const next = attempt(() =>
        ledTeam(
          resolveBasedTeam(
            { slug, name, projectId: project.id },
            base.after,
            back.definition.changes,
            agentOf,
          ).team,
        ),
      );
      if ('refusal' in now) {
        report.notApplied.push({ what, reason: now.refusal });
      }
      if ('value' in now !== 'value' in next) {
        throw new Error(
          `${file} would not run as it does now: ${'refusal' in next ? next.refusal : 'it would stop being refused'}. Nothing was written.`,
        );
      }
      if ('value' in now && 'value' in next) {
        assertSame(file, { ...now.value, name }, next.value);
      }
    }
    files.push({ path: file, content });
    based.push({ slug, name, basedOn: overlay.slug, projectId: project.id });
    report.based.push({ slug, name, projectName: project.name });
  }

  const projectAgents: LibraryAfter['projectAgents'] = [];
  for (const project of before.projects) {
    if (project.agentKind === null) {
      continue;
    }
    const suffix = ' default';
    const name = `${project.name.slice(0, MAX_MEMBER_NAME_LENGTH - suffix.length)}${suffix}`;
    const definition = OwnAgentDefinitionSchema.safeParse({
      name,
      project: project.id,
      agent: project.agentKind,
      approval:
        project.approval === null || project.approval === 'plan'
          ? CHAT_DEFAULT_APPROVAL
          : project.approval,
      ...present('model', project.model),
      ...present('effort', project.effort),
      ...present('contextWindow', project.contextWindow),
      ...present('configDir', project.configDir),
      ...(Object.keys(project.modelParameters).length === 0
        ? {}
        : { modelParameters: project.modelParameters }),
    });
    if (!definition.success) {
      report.notApplied.push({
        what: `What ${project.name} runs new chats on`,
        reason: definition.error.issues
          .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
          .join('; '),
      });
      continue;
    }
    const id = addAgent(definition.data, '');
    const worker = project.teamSlug === null;
    projectAgents.push({ id, projectId: project.id, worker });
    if (project.approval === 'plan') {
      report.notApplied.push({
        what: `Plan mode of ${project.name}`,
        reason: `a saved agent has no Plan mode, so ${name} starts in Ask: pick Plan first in a chat with its agent app`,
      });
    }
    report.projectAgents.push({ id, name, projectName: project.name, worker });
  }
  return { files, based, projectAgents, report };
}

function present<K extends string>(
  key: K,
  value: string | null,
): Partial<Record<K, string>> {
  return value === null ? {} : ({ [key]: value } as Record<K, string>);
}

function attempt<T>(make: () => T): { value: T } | { refusal: string } {
  try {
    return { value: make() };
  } catch (error) {
    return { refusal: messageOf(error) };
  }
}
