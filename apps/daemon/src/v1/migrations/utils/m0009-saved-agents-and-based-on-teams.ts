import { createHash } from 'node:crypto';
import type { Dirent } from 'node:fs';
import {
  copyFile,
  mkdir,
  readdir,
  readFile,
  readlink,
  rename,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { dirname, join, relative } from 'node:path';

import type { Kysely } from 'kysely';
import { z } from 'zod';

import {
  type FileWrite,
  writeFilesTogether,
} from '../../../utils/write-files-together';
import {
  AGENT_LIBRARY_REPORT_FILE,
  AGENT_SUFFIX,
  type AgentLibraryMigrationReport,
  AGENTS_DIR_NAME,
} from '../../agent-library/agent-library.types';
import { readModelParameters } from '../../agents/utils/model-parameters';
import { parseTeamDefinition } from '../../teams/utils/team-definition';
import {
  TEAM_SUFFIX,
  TEAMS_DIR_NAME,
} from '../../teams/utils/team-library-paths';
import {
  TEAM_OVERLAY_SUFFIX,
  TEAM_OVERLAYS_DIR_NAME,
} from '../../teams/utils/team-overlay-yaml';
import {
  type LibraryMigration,
  type LibraryMigrationContext,
  MIGRATION_BACKUPS_DIR,
} from '../migrations.types';
import {
  convertLibrary,
  type LibraryAfter,
  type LibraryBefore,
  type ProjectBefore,
} from './m0009-library-conversion';

const ID = '0009-saved-agents-and-based-on-teams';

/** Written last into the copy: without it the copy is unfinished, and nothing was changed yet. */
const COMPLETE_MARK = 'complete';
/** The mark's name while `down` has put the files back and the rows may not have followed. */
const FILES_RESTORED_MARK = 'files-restored';
/** The mark's name once the copy was put back. */
const RESTORED_MARK = 'restored';
const MANIFEST_FILE = 'manifest.json';

const LAUNCH_COLUMNS = [
  'model',
  'effort',
  'context_window',
  'approval',
  'config_dir',
  'model_parameters',
] as const;

interface LaunchRow {
  agent_kind: string | null;
  model: string | null;
  effort: string | null;
  context_window: string | null;
  approval: string | null;
  config_dir: string | null;
  model_parameters: string | null;
}

interface Tables {
  projects: LaunchRow & {
    id: string;
    name: string;
    team_slug: string | null;
    agent_id: string | null;
    deleted_at: string | null;
  };
  tasks: LaunchRow & {
    id: string;
    project_id: string;
    run_id: string | null;
    status: string;
    team_slug: string | null;
    deleted_at: string | null;
  };
  schedules: LaunchRow & {
    id: string;
    project_id: string | null;
    team_slug: string | null;
    deleted_at: string | null;
  };
  runs: {
    id: string;
    team_id: string | null;
    team_child: string | null;
    agent_id: string | null;
    worker_name: string | null;
    team_overlay_snapshot: string | null;
  };
  usage_activity: { run_id: string | null; team_child: string | null };
  team_change_log: {
    slug: string;
    project_id: string | null;
    team_child: string | null;
  };
}

type SettledTable = 'tasks' | 'schedules';

const ManifestSchema = z.object({
  files: z.array(
    z.object({
      path: z.string(),
      /** Whether the copy holds what stood there before. */
      copied: z.boolean(),
      /** Digest of what the step wrote. */
      wrote: z.string(),
    }),
  ),
  based: z.array(
    z.object({
      slug: z.string(),
      name: z.string(),
      basedOn: z.string(),
      projectId: z.string(),
    }),
  ),
  projects: z.array(
    z.object({ id: z.string(), teamSlug: z.string().nullable() }),
  ),
  settled: z.array(
    z.object({
      table: z.enum(['tasks', 'schedules']),
      id: z.string(),
      before: z.record(z.string(), z.string().nullable()),
    }),
  ),
});
type Manifest = z.infer<typeof ManifestSchema>;

function digest(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

function blankToNull(value: string | null): string | null {
  return value === null || value.trim() === '' ? null : value.trim();
}

/**
 * A copy of what stands at `from`. A file that cannot be opened keeps nobody
 * from starting the app: the step does not read or write it either. Answers
 * the paths left out.
 */
async function copyTree(from: string, to: string): Promise<string[]> {
  let entries: Dirent[];
  try {
    entries = await readdir(from, { withFileTypes: true });
  } catch {
    return [from];
  }
  await mkdir(to, { recursive: true });
  const left: string[] = [];
  for (const entry of entries.filter(({ name }) => !name.startsWith('.'))) {
    const source = join(from, entry.name);
    const target = join(to, entry.name);
    if (entry.isDirectory()) {
      left.push(...(await copyTree(source, target)));
      continue;
    }
    try {
      await copyFile(source, target);
    } catch {
      left.push(source);
      if (entry.isSymbolicLink()) {
        await symlink(await readlink(source), target);
      }
    }
  }
  return left;
}

async function namesIn(dir: string): Promise<string[]> {
  try {
    return (await readdir(dir)).sort();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return [];
    }
    throw error;
  }
}

async function textOf(path: string): Promise<string | null> {
  try {
    return await readFile(path, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return null;
    }
    throw error;
  }
}

async function readable(
  path: string,
): Promise<{ source: string | null; reason?: string; missing?: boolean }> {
  try {
    return { source: await readFile(path, 'utf8') };
  } catch (error) {
    return {
      source: null,
      reason: error instanceof Error ? error.message : String(error),
      missing: (error as NodeJS.ErrnoException).code === 'ENOENT',
    };
  }
}

/**
 * Every project's differences. A folder that cannot be listed is asked for the
 * file of each project that works on its team, so a difference nobody could
 * see refuses the project instead of vanishing.
 */
async function readOverlays(
  overlaysDir: string,
  projects: readonly { id: string; team_slug: string | null }[],
): Promise<LibraryBefore['overlays']> {
  const fileOf = async (slug: string, projectId: string) => ({
    slug,
    projectId,
    ...(await readable(
      join(overlaysDir, slug, `${projectId}${TEAM_OVERLAY_SUFFIX}`),
    )),
  });
  const inUse = projects.flatMap((project) => {
    const slug = blankToNull(project.team_slug);
    return slug === null ? [] : [{ slug, projectId: project.id }];
  });
  const overlays: LibraryBefore['overlays'] = [];
  const slugs = await namesIn(overlaysDir).catch(() => [
    ...new Set(inUse.map(({ slug }) => slug)),
  ]);
  for (const slug of slugs.filter((name) => !name.startsWith('.'))) {
    const names = await namesIn(join(overlaysDir, slug)).catch(() => null);
    if (names === null) {
      for (const { projectId } of inUse.filter((row) => row.slug === slug)) {
        const overlay = await fileOf(slug, projectId);
        if (!overlay.missing) {
          overlays.push(overlay);
        }
      }
      continue;
    }
    for (const name of names) {
      if (name.endsWith(TEAM_OVERLAY_SUFFIX)) {
        overlays.push(
          await fileOf(slug, name.slice(0, -TEAM_OVERLAY_SUFFIX.length)),
        );
      }
    }
  }
  return overlays;
}

async function readBefore(
  db: Kysely<Tables>,
  userDataDir: string,
): Promise<LibraryBefore> {
  const teamsDir = join(userDataDir, TEAMS_DIR_NAME);
  const overlaysDir = join(teamsDir, TEAM_OVERLAYS_DIR_NAME);
  const teams: LibraryBefore['teams'] = [];
  for (const name of await namesIn(teamsDir)) {
    if (name.endsWith(TEAM_SUFFIX) && !name.startsWith('.')) {
      teams.push({
        slug: name.slice(0, -TEAM_SUFFIX.length),
        ...(await readable(join(teamsDir, name))),
      });
    }
  }
  const rows = await db
    .selectFrom('projects')
    .select(['id', 'name', 'team_slug', 'agent_kind', ...LAUNCH_COLUMNS])
    .where('deleted_at', 'is', null)
    .orderBy('id')
    .execute();
  return {
    teams,
    overlays: await readOverlays(overlaysDir, rows),
    projects: rows.map((row): ProjectBefore => ({
      id: row.id,
      name: row.name,
      teamSlug: blankToNull(row.team_slug),
      agentKind: blankToNull(row.agent_kind),
      model: blankToNull(row.model),
      effort: blankToNull(row.effort),
      contextWindow: blankToNull(row.context_window),
      modelParameters: readModelParameters(row.model_parameters),
      approval: blankToNull(row.approval),
      configDir: blankToNull(row.config_dir),
    })),
    agentIds: (await namesIn(join(userDataDir, AGENTS_DIR_NAME))).flatMap(
      (name) =>
        name.endsWith(AGENT_SUFFIX)
          ? [name.slice(0, -AGENT_SUFFIX.length)]
          : [],
    ),
  };
}

function launchesOf(project: ProjectBefore): boolean {
  return (
    project.agentKind !== null ||
    project.model !== null ||
    project.effort !== null ||
    project.approval !== null ||
    project.configDir !== null ||
    project.contextWindow !== null ||
    Object.keys(project.modelParameters).length > 0
  );
}

interface Copy {
  dir: string;
  /** `unfinished`: nothing was changed yet; `files-restored`: a way down whose rows may not have followed. */
  state: 'unfinished' | 'complete' | 'files-restored';
}

interface Settled {
  table: SettledTable;
  id: string;
  before: Record<string, string | null>;
  after: Record<string, string | null>;
}

/**
 * What an open card or a schedule took from its project whenever the project
 * named the same CLI, or none: now its own, since a project lends nothing but
 * its worker.
 */
function settle(
  table: SettledTable,
  row: LaunchRow & { id: string; team_slug: string | null },
  project: ProjectBefore,
): Settled | null {
  if (blankToNull(row.team_slug) !== null) {
    return null;
  }
  const own = {
    model: blankToNull(row.model),
    effort: blankToNull(row.effort),
    context_window: blankToNull(row.context_window),
    approval: blankToNull(row.approval),
    config_dir: blankToNull(row.config_dir),
  };
  const parameters = readModelParameters(row.model_parameters);
  const hasParameters = Object.keys(parameters).length > 0;
  let agentKind = blankToNull(row.agent_kind);
  if (agentKind === null) {
    // One that names no CLI but trims the project's runs on it with its trims.
    const trims =
      hasParameters || Object.values(own).some((value) => value !== null);
    if (project.teamSlug !== null || project.agentKind === null || !trims) {
      return null;
    }
    agentKind = project.agentKind;
  } else if (project.agentKind !== null && project.agentKind !== agentKind) {
    return null;
  }
  const projectParameters = Object.keys(project.modelParameters).length > 0;
  const after: Record<string, string | null> = {
    agent_kind: agentKind,
    model: own.model ?? project.model,
    effort: own.effort ?? project.effort,
    approval: own.approval ?? project.approval,
    config_dir: own.config_dir ?? project.configDir,
    model_parameters:
      hasParameters || own.model !== null || !projectParameters
        ? row.model_parameters
        : JSON.stringify(project.modelParameters),
    context_window:
      own.context_window ?? (own.model === null ? project.contextWindow : null),
  };
  const before = Object.fromEntries(
    Object.keys(after).map((column) => [
      column,
      (row as unknown as Record<string, string | null>)[column] ?? null,
    ]),
  );
  return Object.keys(after).some(
    (column) => blankToNull(after[column]!) !== blankToNull(before[column]!),
  )
    ? { table, id: row.id, before, after }
    : null;
}

async function settledRows(
  db: Kysely<Tables>,
  projects: readonly ProjectBefore[],
): Promise<Settled[]> {
  const settled: Settled[] = [];
  for (const project of projects.filter(launchesOf)) {
    const tasks = await db
      .selectFrom('tasks')
      .select(['id', 'team_slug', 'agent_kind', ...LAUNCH_COLUMNS])
      .where('project_id', '=', project.id)
      .where('status', '!=', 'done')
      .where('deleted_at', 'is', null)
      .execute();
    const schedules = await db
      .selectFrom('schedules')
      .select(['id', 'team_slug', 'agent_kind', ...LAUNCH_COLUMNS])
      .where('project_id', '=', project.id)
      .where('deleted_at', 'is', null)
      .execute();
    settled.push(
      ...tasks.flatMap((row) => settle('tasks', row, project) ?? []),
      ...schedules.flatMap((row) => settle('schedules', row, project) ?? []),
    );
  }
  return settled;
}

async function copiesOf(userDataDir: string): Promise<Copy[]> {
  const backups = join(userDataDir, MIGRATION_BACKUPS_DIR);
  const copies: Copy[] = [];
  for (const name of await namesIn(backups)) {
    if (!name.startsWith(`${ID}-`) || name.startsWith(`${ID}-down-`)) {
      continue;
    }
    const inside = await namesIn(join(backups, name));
    if (!inside.includes(RESTORED_MARK)) {
      copies.push({
        dir: join(backups, name),
        state: inside.includes(FILES_RESTORED_MARK)
          ? 'files-restored'
          : inside.includes(COMPLETE_MARK)
            ? 'complete'
            : 'unfinished',
      });
    }
  }
  return copies;
}

async function manifestIn(dir: string): Promise<Manifest> {
  return ManifestSchema.parse(
    JSON.parse(await readFile(join(dir, MANIFEST_FILE), 'utf8')),
  );
}

/** The files as the copy holds them. With `onlyUntouched`, a file that is no longer as the step wrote it is left alone. */
async function restoreFiles(
  userDataDir: string,
  dir: string,
  manifest: Manifest,
  onlyUntouched: boolean,
): Promise<void> {
  const writes: FileWrite[] = [];
  for (const { path, copied, wrote } of manifest.files) {
    const target = join(userDataDir, path);
    const now = await textOf(target);
    if (now === null || (onlyUntouched && digest(now) !== wrote)) {
      if (onlyUntouched || !copied) {
        continue;
      }
    }
    writes.push({
      path: target,
      content: copied ? await readFile(join(dir, path), 'utf8') : null,
    });
  }
  await writeFilesTogether(writes);
}

/** Whether every file is still what the step wrote, or what it found: nobody has worked in the library since. */
async function untouched(
  userDataDir: string,
  dir: string,
  manifest: Manifest,
): Promise<boolean> {
  for (const { path, copied, wrote } of manifest.files) {
    const now = await textOf(join(userDataDir, path));
    const same =
      now === null
        ? !copied
        : digest(now) === wrote ||
          (copied && now === (await textOf(join(dir, path))));
    if (!same) {
      return false;
    }
  }
  return true;
}

/**
 * A launch cut off before the rows were written: its copy goes back, an
 * unfinished copy goes away. A finished step whose journal is gone (the
 * database was replaced) left a library people worked in since: its files
 * stay, and what it made is answered, for the rows alone.
 */
async function recover({
  userDataDir,
  log,
}: LibraryMigrationContext): Promise<Manifest | null> {
  for (const { dir, state } of await copiesOf(userDataDir)) {
    if (state === 'unfinished') {
      await rm(dir, { recursive: true, force: true });
      continue;
    }
    if (state === 'files-restored') {
      await rename(join(dir, FILES_RESTORED_MARK), join(dir, RESTORED_MARK));
      continue;
    }
    const manifest = await manifestIn(dir);
    if (!(await untouched(userDataDir, dir, manifest))) {
      log('the library was moved before this database: its files stay');
      return manifest;
    }
    await restoreFiles(userDataDir, dir, manifest, true);
    await rename(join(dir, COMPLETE_MARK), join(dir, RESTORED_MARK));
    log(`put the library back from ${dir} after a launch that was cut off`);
  }
  return null;
}

async function backUp(
  { userDataDir, now, log }: LibraryMigrationContext,
  after: LibraryAfter,
  settled: readonly Settled[],
  projects: readonly ProjectBefore[],
): Promise<{ dir: string; notCopied: string[] }> {
  const dir = join(
    userDataDir,
    MIGRATION_BACKUPS_DIR,
    `${ID}-${now.toISOString().replaceAll(':', '-')}`,
  );
  const teams = join(userDataDir, TEAMS_DIR_NAME);
  await mkdir(dir, { recursive: true });
  const notCopied =
    (await namesIn(teams)).length === 0
      ? []
      : (await copyTree(teams, join(dir, TEAMS_DIR_NAME))).map((path) =>
          relative(userDataDir, path),
        );
  for (const path of notCopied) {
    log(`not copied, it cannot be opened: ${path}`);
  }
  const moved = new Set([
    ...after.based.map(({ projectId }) => projectId),
    ...after.projectAgents.flatMap(({ projectId, worker }) =>
      worker ? [projectId] : [],
    ),
  ]);
  const manifest: Manifest = {
    files: await Promise.all(
      after.files.map(async ({ path, content }) => ({
        path,
        copied: (await textOf(join(dir, path))) !== null,
        wrote: digest(content),
      })),
    ),
    based: after.based,
    projects: projects
      .filter(({ id }) => moved.has(id))
      .map(({ id, teamSlug }) => ({ id, teamSlug })),
    settled: settled.map(({ table, id, before }) => ({ table, id, before })),
  };
  await writeFile(join(dir, MANIFEST_FILE), JSON.stringify(manifest, null, 2), {
    mode: 0o600,
  });
  await writeFile(join(dir, COMPLETE_MARK), `${now.toISOString()}\n`);
  return { dir, notCopied };
}

async function setRow(
  db: Kysely<Tables>,
  table: SettledTable,
  id: string,
  values: Record<string, string | null>,
): Promise<void> {
  if (table === 'tasks') {
    await db.updateTable('tasks').set(values).where('id', '=', id).execute();
    return;
  }
  await db.updateTable('schedules').set(values).where('id', '=', id).execute();
}

const SnapshotProjectSchema = z.object({ projectId: z.string() });

/** The threads that ran a project's differences, by the team those differences became. */
async function childRuns(
  db: Kysely<Tables>,
  based: LibraryAfter['based'],
): Promise<Map<string, string[]>> {
  const slugs = [...new Set(based.map(({ basedOn }) => basedOn))];
  const found = new Map<string, string[]>();
  if (slugs.length === 0) {
    return found;
  }
  const ids = await db
    .selectFrom('runs')
    .select('id')
    .where('team_id', 'in', slugs)
    .execute();
  for (const { id } of ids) {
    const row = await db
      .selectFrom('runs')
      .select(['team_id', 'team_overlay_snapshot'])
      .where('id', '=', id)
      .executeTakeFirst();
    if (!row?.team_overlay_snapshot) {
      continue;
    }
    let projectId: string;
    try {
      projectId = SnapshotProjectSchema.parse(
        JSON.parse(row.team_overlay_snapshot),
      ).projectId;
    } catch {
      continue;
    }
    const child = based.find(
      (entry) => entry.projectId === projectId && entry.basedOn === row.team_id,
    );
    if (child !== undefined) {
      found.set(child.slug, [...(found.get(child.slug) ?? []), id]);
    }
  }
  return found;
}

const IDS_A_STATEMENT = 400;

function slices<T>(values: readonly T[]): T[][] {
  return Array.from(
    { length: Math.ceil(values.length / IDS_A_STATEMENT) },
    (_, at) => values.slice(at * IDS_A_STATEMENT, (at + 1) * IDS_A_STATEMENT),
  );
}

async function writeRows(
  db: Kysely<Tables>,
  after: Pick<LibraryAfter, 'based' | 'projectAgents'>,
  settled: readonly Settled[],
): Promise<void> {
  for (const { projectId, slug, basedOn } of after.based) {
    await db
      .updateTable('projects')
      .set({ team_slug: slug })
      .where('id', '=', projectId)
      .where('team_slug', '=', basedOn)
      .execute();
  }
  for (const { projectId, id, worker } of after.projectAgents) {
    if (worker) {
      await db
        .updateTable('projects')
        .set({ agent_id: id })
        .where('id', '=', projectId)
        .execute();
    }
  }
  for (const { table, id, after: values } of settled) {
    await setRow(db, table, id, values);
  }
  // A card its project's CLI worked goes on in the same thread under the agent that CLI became.
  for (const { projectId, id, worker } of after.projectAgents) {
    if (!worker) {
      continue;
    }
    const cards = await db
      .selectFrom('tasks')
      .select('run_id')
      .where('project_id', '=', projectId)
      .where('agent_kind', 'is', null)
      .where('team_slug', 'is', null)
      .where('run_id', 'is not', null)
      .where('deleted_at', 'is', null)
      .execute();
    for (const ids of slices(cards.flatMap((card) => card.run_id ?? []))) {
      await db
        .updateTable('runs')
        .set({ agent_id: id })
        .where('id', 'in', ids)
        .where('team_id', 'is', null)
        .execute();
    }
  }
  const runs = await childRuns(db, after.based);
  for (const { slug, name, basedOn, projectId } of after.based) {
    for (const ids of slices(runs.get(slug) ?? [])) {
      await db
        .updateTable('runs')
        .set({ team_child: slug, worker_name: name })
        .where('id', 'in', ids)
        .execute();
      await db
        .updateTable('usage_activity')
        .set({ team_child: slug })
        .where('run_id', 'in', ids)
        .execute();
    }
    await db
      .updateTable('team_change_log')
      .set({ team_child: slug })
      .where('slug', '=', basedOn)
      .where('project_id', '=', projectId)
      .execute();
  }
}

/** Library files made after the step, which the older version cannot read. */
async function leftBehind(
  userDataDir: string,
  manifest: Manifest,
): Promise<string[]> {
  const known = new Set(manifest.files.map(({ path }) => path));
  const left: string[] = [];
  for (const [dir, suffix] of [
    [TEAMS_DIR_NAME, TEAM_SUFFIX],
    [AGENTS_DIR_NAME, AGENT_SUFFIX],
  ] as const) {
    for (const name of await namesIn(join(userDataDir, dir))) {
      const path = `${dir}/${name}`;
      if (!name.endsWith(suffix) || known.has(path)) {
        continue;
      }
      const source = await textOf(join(userDataDir, path));
      if (dir === AGENTS_DIR_NAME || !isWhole(source)) {
        left.push(path);
      }
    }
  }
  return left;
}

function isWhole(source: string | null): boolean {
  try {
    return source !== null && parseTeamDefinition(source).kind === 'inline';
  } catch {
    return true;
  }
}

async function putFilesBack(
  {
    userDataDir,
    now,
    log,
  }: Pick<LibraryMigrationContext, 'userDataDir' | 'now' | 'log'>,
  dir: string,
  manifest: Manifest,
): Promise<void> {
  const aside = join(
    userDataDir,
    MIGRATION_BACKUPS_DIR,
    `${ID}-down-${now.toISOString().replaceAll(':', '-')}`,
  );
  for (const { path } of manifest.files) {
    const text = await textOf(join(userDataDir, path));
    if (text !== null) {
      await mkdir(dirname(join(aside, path)), { recursive: true });
      await writeFile(join(aside, path), text);
    }
  }
  await restoreFiles(userDataDir, dir, manifest, false);
  await rm(join(userDataDir, AGENT_LIBRARY_REPORT_FILE), { force: true });
  await rename(join(dir, COMPLETE_MARK), join(dir, FILES_RESTORED_MARK));
  log(`put the library back from ${dir}; what it replaced is in ${aside}`);
  for (const path of await leftBehind(userDataDir, manifest)) {
    log(`not put back, made after the update: ${path}`);
  }
  log(
    'settings.json is not changed: a run configuration with a prompt or a saved agent is dropped by the older version at its next write',
  );
}

async function putRowsBack(
  db: Kysely<Tables>,
  manifest: Manifest,
): Promise<void> {
  for (const { id, teamSlug } of manifest.projects) {
    await db
      .updateTable('projects')
      .set({ team_slug: teamSlug, agent_id: null })
      .where('id', '=', id)
      .execute();
  }
  for (const { table, id, before } of manifest.settled) {
    await setRow(db, table, id, before);
  }
  await db
    .updateTable('runs')
    .set({ agent_id: null })
    .where('agent_id', 'is not', null)
    .execute();
  const children = manifest.based.map(({ slug }) => slug);
  if (children.length > 0) {
    await db
      .updateTable('runs')
      .set({ team_child: null, worker_name: null })
      .where('team_child', 'in', children)
      .execute();
    await db
      .updateTable('usage_activity')
      .set({ team_child: null })
      .where('team_child', 'in', children)
      .execute();
    await db
      .updateTable('team_change_log')
      .set({ team_child: null })
      .where('team_child', 'in', children)
      .execute();
  }
}

/**
 * Turns each team member into a saved agent and each project's differences
 * from its default team into a team based on it. Everything is worked out and
 * checked in memory first; the old files and row values are copied under
 * `backups/` before the first write, and the old `overlays/` folder and the
 * projects' old launch columns stay where they are.
 */
export const savedAgentsAndBasedOnTeams: LibraryMigration = {
  id: ID,
  kind: 'library',
  async up(context) {
    const { userDataDir, now, log } = context;
    const db = context.db as Kysely<Tables>;
    const moved = await recover(context);
    if (moved !== null) {
      const names = new Set(await namesIn(join(userDataDir, TEAMS_DIR_NAME)));
      const based = moved.based.filter(({ slug }) =>
        names.has(`${slug}${TEAM_SUFFIX}`),
      );
      return (tx) =>
        writeRows(tx as Kysely<Tables>, { based, projectAgents: [] }, []);
    }
    const before = await readBefore(db, userDataDir);
    const after = convertLibrary(before);
    const settled = await settledRows(db, before.projects);
    if (after.files.length === 0 && settled.length === 0) {
      return () => Promise.resolve();
    }
    const { dir, notCopied } = await backUp(
      context,
      after,
      settled,
      before.projects,
    );
    const named = new Set(after.report.notApplied.map(({ what }) => what));
    const report: AgentLibraryMigrationReport = {
      at: now.toISOString(),
      backupDir: dir,
      ...after.report,
      notApplied: [
        ...after.report.notApplied,
        ...notCopied
          .filter((path) => !named.has(path))
          .map((path) => ({
            what: path,
            reason: 'it cannot be opened, so the backup does not hold it',
          })),
      ],
      settled: {
        tasks: settled.filter(({ table }) => table === 'tasks').length,
        schedules: settled.filter(({ table }) => table === 'schedules').length,
      },
    };
    await writeFilesTogether([
      ...after.files.map(({ path, content }) => ({
        path: join(userDataDir, path),
        content,
      })),
      {
        path: join(userDataDir, AGENT_LIBRARY_REPORT_FILE),
        content: JSON.stringify(report, null, 2),
      },
    ]);
    log(
      `saved agents: ${after.files.length} file(s) written, the old ones are in ${dir}`,
    );
    return (tx) => writeRows(tx as Kysely<Tables>, after, settled);
  },
  async down({ userDataDir, now, log }) {
    const copy = (await copiesOf(userDataDir)).findLast(
      ({ state }) => state !== 'unfinished',
    );
    if (copy === undefined) {
      log(
        'this profile had no library to move, so there is nothing to put back',
      );
      return () => Promise.resolve();
    }
    const manifest = await manifestIn(copy.dir);
    if (copy.state === 'complete') {
      await putFilesBack({ userDataDir, now, log }, copy.dir, manifest);
    }
    return (tx) => putRowsBack(tx as Kysely<Tables>, manifest);
  },
};
