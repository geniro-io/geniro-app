import { EntityManager, type FilterQuery } from '@mikro-orm/sqlite';
import { Injectable } from '@nestjs/common';
import { BaseDao } from '@packages/mikroorm';
import { sql } from 'kysely';

import { readOffThread } from '../../../db/off-thread-read';
import { MACHINE_LOCATION_PREFIX } from '../../machines/machines.types';
import { Run } from '../../runs/entity/run.entity';
import type { AgentKind, RunStatus, TaskRunPlace } from '../../runs/runs.types';
import { baseTeamSnapshotOf } from '../../teams/utils/team-snapshot';
import type {
  ActivityWindow,
  ChatListScope,
  ChatTextDatabase,
  ContextLevel,
  GoalProofCount,
  PromptCacheTtlReason,
  RunFacts,
  RunListPage,
  RunPullRequest,
  RunUsageFacts,
  SettleFigures,
  TaskStageLine,
  ThreadListFilter,
  ThreadListPage,
} from '../chat.types';
import { agentFlagRunKindOf } from '../utils/agent-flags';
import { eventLoopSlicer } from '../utils/event-loop-slices';
import { proofCountOf } from '../utils/goal-check-rules';
import { idBatches } from '../utils/id-batches';
import { positive } from '../utils/positive-figure';
import { readRunPullRequests } from '../utils/pull-request-capture';
import {
  hasActivityWindow,
  newestItemAt,
  newestUserMessageAt,
  type RunActivityCursor,
  runIdsActiveIn,
  runIdsByActivity,
  windowBounds,
} from '../utils/run-activity';
import { readRunGoals } from '../utils/run-goals';
import { AGENT_ORIGIN, CHAT_TEAM_ORIGIN } from '../utils/run-kind';
import { workplaceOf } from '../utils/run-workplace';
import { readRunStageProgress, stageLineOf } from '../utils/stage-progress';
import {
  LESSONS_PURPOSES,
  notSystemAnalysis,
} from '../utils/system-analysis-filter';
import {
  WORK_ADJUSTMENT_FIELDS,
  type WorkAdjustments,
} from '../utils/wall-worked';

/** Whole rows per {@link RunDao.rowsInOrder} statement. */
const WHOLE_RUNS_PER_READ = 20;

/** Runs per {@link RunDao.digestFactsOf} statement: `archived_at` sits behind a run's instruction copies, so each row walks them. */
const DIGEST_RUNS_PER_READ = 25;

interface RunSnapshotDatabase {
  runs: {
    id: string;
    deleted_at: number | null;
    team_snapshot: string | null;
    pending_team_proposal: string | null;
  };
}

/** The columns {@link RunDao.analysisUsageFacts} reads, as stored. */
interface AnalysisFactsDatabase {
  runs: {
    id: string;
    deleted_at: number | null;
    team_id: string | null;
    agent_kind: Run['agentKind'];
    created_at: number;
    project_id: string | null;
    analysis_purpose: Run['analysisPurpose'];
    analysis_source_run_id: string | null;
    analysis_team_slug: string | null;
    edits_team_slug: string | null;
    edits_project_id: string | null;
    command_center: number | boolean | null;
  };
}

const PROJECT_COLUMNS = [
  'id',
  'projectId',
  'projectSource',
  'taskId',
  'cwd',
] as const;
type RunProjectRow = Pick<Run, (typeof PROJECT_COLUMNS)[number]>;

@Injectable()
export class RunDao extends BaseDao<Run> {
  private readonly leaving = new Set<string>();

  constructor(em: EntityManager) {
    super(em, Run);
  }

  /** Null, too, for a run {@link asGone} is deleting. */
  override async getById(
    id: string,
    txEm?: EntityManager,
  ): Promise<Run | null> {
    return this.leaving.has(id) ? null : super.getById(id, txEm);
  }

  /**
   * Deletes a run's rows through `work`. They go in parts with the daemon
   * answering in between, so the run reads as already deleted meanwhile, and
   * every action on it is refused before it writes anything.
   */
  async asGone<T>(runId: string, work: () => Promise<T>): Promise<T> {
    this.leaving.add(runId);
    try {
      return await work();
    } finally {
      this.leaving.delete(runId);
    }
  }

  /**
   * Whether any run's frozen copy of its team, or its standing `propose_team`
   * card, contains `text` (a stored file's id), deleted runs included.
   */
  async teamSnapshotOrProposalMentions(text: string): Promise<boolean> {
    const found = await readOffThread(
      this.em,
      this.runsTable()
        .where((eb) =>
          eb.or([
            eb('team_snapshot', 'like', `%${text}%`),
            eb('pending_team_proposal', 'like', `%${text}%`),
          ]),
        )
        .limit(1),
    );
    return found.length > 0;
  }

  /**
   * The runs whose frozen copy of their team contains `text`, created at or
   * after `since` unless it is null. The copies run to hundreds of KB a run, so
   * a read of every one leaves the event loop alone.
   */
  async idsWithTeamSnapshotMentioning(
    text: string,
    since: Date | null,
    txEm?: EntityManager,
  ): Promise<string[]> {
    const query = this.snapshotsMentioning(text).where(
      'deleted_at',
      'is',
      null,
    );
    if (since === null) {
      return (await readOffThread(txEm ?? this.em, query)).map(({ id }) => id);
    }
    const recent = await this.getRepo(txEm).find(
      { createdAt: { $gte: since } },
      { fields: ['id'], disableIdentityMap: true },
    );
    return recent.length === 0
      ? []
      : (
          await query
            .where(
              'id',
              'in',
              recent.map(({ id }) => id),
            )
            .execute()
        ).map(({ id }) => id);
  }

  private snapshotsMentioning(text: string) {
    return this.runsTable().where('team_snapshot', 'like', `%${text}%`);
  }

  private runsTable() {
    return this.em
      .fork()
      .getKysely<RunSnapshotDatabase>({ convertValues: false })
      .selectFrom('runs')
      .select('id');
  }

  /**
   * These runs' whole rows, in the order asked; an id with no live run is left
   * out. A row carries its team copies, hundreds of KB each, so they are read a
   * few at a time with a turn of the event loop between the slices.
   */
  async rowsInOrder(
    runIds: readonly string[],
    txEm?: EntityManager,
  ): Promise<Run[]> {
    const slice = eventLoopSlicer();
    const rows = new Map<string, Run>();
    for (const batch of idBatches(runIds, WHOLE_RUNS_PER_READ)) {
      for (const run of await this.getRepo(txEm).find(
        { id: { $in: batch } },
        { disableIdentityMap: true },
      )) {
        rows.set(run.id, run);
      }
      await slice();
    }
    return runIds.flatMap((runId) => rows.get(runId) ?? []);
  }

  /**
   * Single-agent chat runs (no team), newest first, filtered by how much
   * of the archive the caller asked for.
   *
   * `all` states NO condition on `archivedAt` rather than a condition matching
   * both sides — an `$in` over null and non-null is the same rows written as a
   * predicate SQL cannot use an index for, and one that a nullable column
   * makes easy to get subtly wrong.
   *
   * **System chats are listed only on request** (`includeSystem`): a thread's
   * or a team's analysis, the system analysis, a team builder's chat and a
   * project's own chat. The Chats screen asks for them and draws them in its
   * System section; every other reader — the command center's board among
   * them — keeps the listing of ordinary chats. The command center's manager
   * and the hidden lessons reflections are never listed.
   */
  async listChats(
    scope: ChatListScope,
    txEm?: EntityManager,
    page: RunListPage = {},
    { includeSystem = false }: { includeSystem?: boolean } = {},
  ): Promise<Run[]> {
    const kind: FilterQuery<Run> = includeSystem
      ? NOT_LESSONS_REFLECTION
      : {
          editsTeamSlug: null,
          editsProjectId: null,
          analysisSourceRunId: null,
          analysisTeamSlug: null,
          ...NOT_SYSTEM_ANALYSIS,
        };
    return this.listPage(
      {
        $and: [
          { teamId: null, commandCenter: null, ...scopeFilter(scope) },
          kind,
        ],
      },
      page,
      txEm,
    );
  }

  /**
   * A page of the user's conversations with one agent, a bare CLI's and a saved
   * agent's alike (`isChatRun`), newest first. Never a saved team's run, a chat
   * of Geniro's own or an archived one.
   */
  conversations(
    { projectId, ...page }: RunListPage & { projectId?: string },
    txEm?: EntityManager,
  ): Promise<Run[]> {
    return this.listPage(
      {
        $and: [
          CONVERSATION,
          { archivedAt: null },
          projectId === undefined ? {} : { projectId },
        ],
      },
      page,
      txEm,
    );
  }

  /** One of them by its id, an archived one included. */
  conversation(runId: string, txEm?: EntityManager): Promise<Run | null> {
    return this.getOne(
      { $and: [CONVERSATION, { id: runId }] },
      undefined,
      txEm,
    );
  }

  /**
   * One page of the threads an agent may reach: chats and team runs alike,
   * never a builder, project or analysis one, and an archived one only when
   * asked. The caller's own project first, then the last active, each run
   * dated by its newest transcript row (`utils/run-activity.ts`) — its
   * creation when it has none, which falls in no activity window.
   */
  async listThreads(
    filter: ThreadListFilter,
    txEm?: EntityManager,
  ): Promise<ThreadListPage> {
    const em = txEm ?? this.em.fork();
    const db = em.getKysely<ChatTextDatabase>({ convertValues: false });
    let ranked = db
      .selectFrom('runs as r')
      .select((eb) => [
        'r.id',
        newestItemAt(eb).as('last_activity_at'),
        newestUserMessageAt(eb).as('last_user_message_at'),
        eb.fn.coalesce(newestItemAt(eb), eb.ref('r.created_at')).as('sort_at'),
        (filter.callerProjectId === null
          ? eb.lit(1)
          : eb
              .case()
              .when('r.project_id', '=', filter.callerProjectId)
              .then(0)
              .else(1)
              .end()
        ).as('rank'),
      ])
      .where('r.deleted_at', 'is', null)
      .where('r.edits_team_slug', 'is', null)
      .where('r.edits_project_id', 'is', null)
      .where('r.analysis_source_run_id', 'is', null)
      .where('r.analysis_team_slug', 'is', null)
      .where((eb) => notSystemAnalysis(eb, eb.ref('r.analysis_purpose')))
      .where('r.command_center', 'is', null)
      .where('r.id', '!=', filter.excludeRunId);
    if (!filter.includeArchived) {
      ranked = ranked.where('r.archived_at', 'is', null);
    }
    if (filter.query !== null) {
      const titled = await this.idsTitled(filter.query, em);
      ranked = ranked.where(
        sql<boolean>`r.id in (select value from json_each(${JSON.stringify(titled)}))`,
      );
    }
    if (filter.projectId !== null) {
      ranked = ranked.where('r.project_id', '=', filter.projectId);
    }
    let page = db.selectFrom(ranked.as('t')).selectAll();
    const { window, after } = filter;
    if (window !== undefined) {
      page = page.where((eb) =>
        windowBounds(eb, eb.ref('t.last_activity_at'), window),
      );
    }
    if (after !== null) {
      page = page.where((eb) =>
        eb.or([
          eb('t.rank', '>', after.rank),
          eb.and([
            eb('t.rank', '=', after.rank),
            eb('t.sort_at', '<', after.sortAt),
          ]),
          eb.and([
            eb('t.rank', '=', after.rank),
            eb('t.sort_at', '=', after.sortAt),
            eb('t.id', '<', after.id),
          ]),
        ]),
      );
    }
    const rows = await page
      .orderBy('t.rank', 'asc')
      .orderBy('t.sort_at', 'desc')
      .orderBy('t.id', 'desc')
      .limit(filter.limit + 1)
      .execute();
    const shown = rows.slice(0, filter.limit);
    const runs = new Map(
      shown.length === 0
        ? []
        : (
            await this.getRepo(em).find(
              { id: { $in: shown.map((row) => row.id) } },
              { disableIdentityMap: true },
            )
          ).map((run) => [run.id, run] as const),
    );
    const last = shown.at(-1);
    return {
      runs: shown.flatMap((row) => {
        const run = runs.get(row.id);
        return run === undefined
          ? []
          : [
              {
                run,
                lastActivityAt: dateOf(row.last_activity_at),
                lastUserMessageAt: dateOf(row.last_user_message_at),
              },
            ];
      }),
      next:
        rows.length > filter.limit && last !== undefined
          ? {
              rank: Number(last.rank),
              sortAt: Number(last.sort_at),
              id: last.id,
            }
          : null,
    };
  }

  /** Matched here, not by `LIKE`: SQLite folds letter case for ASCII only. */
  private async idsTitled(query: string, em: EntityManager): Promise<string[]> {
    const term = query.toLowerCase();
    const runs = await this.getRepo(em).find(
      { title: { $ne: null } },
      { fields: ['id', 'title'], disableIdentityMap: true },
    );
    return runs
      .filter((run) => run.title?.toLowerCase().includes(term))
      .map((run) => run.id);
  }

  /**
   * One page of a listing, newest first — or last active first when `page`
   * says so. `id` breaks a tie so the cursor names one place in the order and
   * no row is skipped or repeated across pages.
   */
  private async listPage(
    where: FilterQuery<Run>,
    page: RunListPage,
    txEm?: EntityManager,
  ): Promise<Run[]> {
    const { before, byActivity, runId, cwd, runIds, limit, active } = page;
    const narrowed: FilterQuery<Run>[] = [where];
    if (runId !== undefined) {
      narrowed.push({ id: runId });
    }
    if (cwd !== undefined) {
      narrowed.push({ cwd });
    }
    if (runIds !== undefined) {
      if (runIds.length === 0) {
        return [];
      }
      narrowed.push({ id: { $in: [...runIds] } });
    }
    if (hasActivityWindow(active)) {
      const ids = await this.runIdsActiveIn(active, txEm);
      if (ids.length === 0) {
        return [];
      }
      narrowed.push({ id: { $in: ids } });
    }
    if (byActivity !== undefined) {
      return this.rowsInOrder(
        await this.idsByActivity(
          { $and: narrowed },
          byActivity.before,
          limit,
          txEm,
        ),
        txEm,
      );
    }
    if (before !== undefined) {
      narrowed.push({
        $or: [
          { createdAt: { $lt: before.createdAt } },
          { createdAt: before.createdAt, id: { $lt: before.id } },
        ],
      });
    }
    const listed = await this.getRepo(txEm).find(
      { $and: narrowed },
      {
        fields: ['id'],
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        ...(limit === undefined ? {} : { limit }),
        disableIdentityMap: true,
      },
    );
    return this.rowsInOrder(
      listed.map((run) => run.id),
      txEm,
    );
  }

  /** The runs `where` names, last active first, at most `limit` after `before`. */
  private async idsByActivity(
    where: FilterQuery<Run>,
    before: RunActivityCursor | undefined,
    limit: number | undefined,
    txEm?: EntityManager,
  ): Promise<string[]> {
    const em = txEm ?? this.em.fork();
    const named = new Set(
      (
        await this.getRepo(em).find(where, {
          fields: ['id'],
          disableIdentityMap: true,
        })
      ).map((run) => run.id),
    );
    const ranked = await readOffThread(
      em,
      runIdsByActivity(
        em.getKysely<ChatTextDatabase>({ convertValues: false }),
        before,
      ),
    );
    return ranked
      .map((row) => row.id)
      .filter((id) => named.has(id))
      .slice(0, limit);
  }

  async runIdsActiveIn(
    window: ActivityWindow,
    txEm?: EntityManager,
  ): Promise<string[]> {
    const em = txEm ?? this.em.fork();
    const rows = await readOffThread(
      em,
      runIdsActiveIn(
        em.getKysely<ChatTextDatabase>({ convertValues: false }),
        window,
      ),
    );
    return rows.map((row) => row.id);
  }

  /**
   * Every chat opened to EDIT one library team, newest first.
   *
   * Archived rows are included deliberately: the two readers want opposite
   * things from the shelf — reopening the builder's panel should find a chat
   * the user shelved rather than silently start a second one, and deleting the
   * team must destroy every chat about it, shelved ones included.
   */
  async listEditingTeam(slug: string, txEm?: EntityManager): Promise<Run[]> {
    return this.getRepo(txEm).find(
      { editsTeamSlug: slug },
      { orderBy: { createdAt: 'desc' }, disableIdentityMap: true },
    );
  }

  /** How many chats a project delete leaves in the chat list, archived ones included: all but the project's own, which go with it. */
  async countKeptWithoutProject(
    projectId: string,
    txEm?: EntityManager,
  ): Promise<number> {
    return this.getRepo(txEm).count({
      projectId,
      $or: [{ editsProjectId: null }, { editsTeamSlug: { $ne: null } }],
    });
  }

  /** How many chats of a project's own it has, archived ones included. */
  async countEditingProject(
    projectId: string,
    txEm?: EntityManager,
  ): Promise<number> {
    return this.getRepo(txEm).count({
      editsProjectId: projectId,
      editsTeamSlug: null,
    });
  }

  /** Every project's own chat for one project, newest first — archived ones included, for the reason {@link listEditingTeam} gives. */
  async listEditingProject(
    projectId: string,
    txEm?: EntityManager,
  ): Promise<Run[]> {
    return this.getRepo(txEm).find(
      { editsProjectId: projectId, editsTeamSlug: null },
      { orderBy: { createdAt: 'desc' }, disableIdentityMap: true },
    );
  }

  /** The command center's manager chats, newest first — archived ones included. */
  async listCommandCenterChats(txEm?: EntityManager): Promise<Run[]> {
    return this.getRepo(txEm).find(
      { commandCenter: true },
      { orderBy: { createdAt: 'desc' }, disableIdentityMap: true },
    );
  }

  /** The projects that have an own chat, archived ones included. */
  async projectChatProjectIds(txEm?: EntityManager): Promise<string[]> {
    const runs = await this.getRepo(txEm).find(
      { editsProjectId: { $ne: null }, editsTeamSlug: null },
      { fields: ['id', 'editsProjectId'], disableIdentityMap: true },
    );
    return [
      ...new Set(
        runs.flatMap((run) =>
          run.editsProjectId === null ? [] : [run.editsProjectId],
        ),
      ),
    ];
  }

  /**
   * Every analysis started on one thread, newest first, lessons reflections
   * included. Archived rows are included: the source's delete must take them
   * all.
   */
  async listAnalysesOf(
    sourceRunId: string,
    txEm?: EntityManager,
  ): Promise<Run[]> {
    return this.getRepo(txEm).find(
      { analysisSourceRunId: sourceRunId },
      { orderBy: { createdAt: 'desc' }, disableIdentityMap: true },
    );
  }

  /**
   * The user's own analyses of one thread ("Analyze thread"), newest first —
   * never a lessons reflection. A thread keeps one — a new one replaces it —
   * so more than one means a replace that did not finish, and the reader
   * takes the newest.
   */
  async listReviewAnalysesOf(
    sourceRunId: string,
    txEm?: EntityManager,
  ): Promise<Run[]> {
    return this.getRepo(txEm).find(
      { $and: [{ analysisSourceRunId: sourceRunId }, REVIEW_PURPOSE] },
      { orderBy: { createdAt: 'desc' }, disableIdentityMap: true },
    );
  }

  /** One thread's lessons reflections, newest first, archived ones included. */
  async listLessonReflectionsOf(
    sourceRunId: string,
    txEm?: EntityManager,
  ): Promise<Run[]> {
    return this.getRepo(txEm).find(
      { analysisSourceRunId: sourceRunId, analysisPurpose: 'lessons' },
      { orderBy: { createdAt: 'desc' }, disableIdentityMap: true },
    );
  }

  /**
   * Every analysis started on one library team, newest first — archived
   * rows included, for the reason {@link listAnalysesOf} gives.
   */
  async listTeamAnalyses(slug: string, txEm?: EntityManager): Promise<Run[]> {
    return this.getRepo(txEm).find(
      { analysisTeamSlug: slug },
      { orderBy: { createdAt: 'desc' }, disableIdentityMap: true },
    );
  }

  async isTeamAnalysis(id: string, txEm?: EntityManager): Promise<boolean> {
    return (
      (await this.getRepo(txEm).count({
        id,
        analysisTeamSlug: { $ne: null },
      })) > 0
    );
  }

  /** What a list of a team's analyses needs of each, newest first, archived ones included. */
  async teamAnalysisFacts(
    slug: string,
    txEm?: EntityManager,
  ): Promise<
    Pick<Run, 'id' | 'createdAt' | 'status' | 'archivedAt' | 'analysisRuns'>[]
  > {
    return this.getRepo(txEm).find(
      { analysisTeamSlug: slug },
      {
        fields: ['id', 'createdAt', 'status', 'archivedAt', 'analysisRuns'],
        orderBy: { createdAt: 'desc' },
        disableIdentityMap: true,
      },
    );
  }

  /**
   * Every analysis of a team a newer one followed: kept as history, its card
   * no longer waits on the user, so its undecided items read as unanswered.
   */
  async followedTeamAnalyses(
    slug: string,
    txEm?: EntityManager,
  ): Promise<Set<string>> {
    const [, ...followed] = await this.getRepo(txEm).find(
      { analysisTeamSlug: slug },
      {
        fields: ['id'],
        orderBy: { createdAt: 'desc' },
        disableIdentityMap: true,
      },
    );
    return new Set(followed.map((run) => run.id));
  }

  /**
   * Every chat that can file recommendations or member assessments about a
   * library team — its analyses and its builder chats, and every thread
   * analysis, whose source may be one of its runs — archived ones included.
   */
  async teamLedgerChats(
    txEm?: EntityManager,
  ): Promise<
    Pick<
      Run,
      | 'id'
      | 'analysisTeamSlug'
      | 'editsTeamSlug'
      | 'analysisSourceRunId'
      | 'agentKind'
      | 'model'
    >[]
  > {
    return this.getRepo(txEm).find(
      {
        $and: [
          {
            $or: [
              { analysisTeamSlug: { $ne: null } },
              { editsTeamSlug: { $ne: null } },
              { analysisSourceRunId: { $ne: null } },
            ],
          },
          REVIEW_PURPOSE,
        ],
      },
      {
        fields: [
          'id',
          'analysisTeamSlug',
          'editsTeamSlug',
          'analysisSourceRunId',
          'agentKind',
          'model',
        ],
        disableIdentityMap: true,
      },
    );
  }

  /** Every system analysis, archived ones included, newest first. */
  async systemAnalysisIds(txEm?: EntityManager): Promise<string[]> {
    return (
      await this.getRepo(txEm ?? this.em.fork()).find(
        { analysisPurpose: 'system' },
        {
          fields: ['id'],
          orderBy: { createdAt: 'desc' },
          disableIdentityMap: true,
        },
      )
    ).map((run) => run.id);
  }

  /** One page of system analyses, newest first, created before `before` when given. */
  async listSystemAnalyses(
    page: { limit: number; before?: Date },
    txEm?: EntityManager,
  ): Promise<Run[]> {
    return this.getRepo(txEm ?? this.em.fork()).find(
      {
        analysisPurpose: 'system',
        ...(page.before === undefined
          ? {}
          : { createdAt: { $lt: page.before } }),
      },
      {
        orderBy: { createdAt: 'desc', id: 'desc' },
        limit: page.limit,
        disableIdentityMap: true,
      },
    );
  }

  /**
   * Where the runs created since `since` were filed — any at all, their
   * projects and their teams — archived ones included.
   */
  async placesWithRunsSince(
    since: Date,
    txEm?: EntityManager,
  ): Promise<{ any: boolean; projectIds: string[]; teamSlugs: string[] }> {
    const rows = await this.getRepo(txEm).find(
      { createdAt: { $gte: since } },
      { fields: ['projectId', 'teamId'], disableIdentityMap: true },
    );
    const projectIds = new Set<string>();
    const teamSlugs = new Set<string>();
    for (const run of rows) {
      if (run.projectId !== null) {
        projectIds.add(run.projectId);
      }
      if (run.teamId !== null) {
        teamSlugs.add(run.teamId);
      }
    }
    return {
      any: rows.length > 0,
      projectIds: [...projectIds],
      teamSlugs: [...teamSlugs],
    };
  }

  /** The slugs of every team some analysis was started on. */
  async teamAnalysisSlugs(txEm?: EntityManager): Promise<string[]> {
    const rows = await this.getRepo(txEm).find(
      { analysisTeamSlug: { $ne: null } },
      { fields: ['analysisTeamSlug'], disableIdentityMap: true },
    );
    return [...new Set(rows.map((run) => run.analysisTeamSlug!))];
  }

  /**
   * A library team's newest runs, newest first, archived ones included: at
   * most `limit` (null for all) of those started at or after `since` (null for
   * every one). A team analysis reads the first of these.
   */
  async newestTeamRuns(
    slug: string,
    limit: number | null,
    since: Date | null,
    txEm?: EntityManager,
  ): Promise<
    Pick<
      Run,
      | 'id'
      | 'status'
      | 'title'
      | 'createdAt'
      | 'cwd'
      | 'remoteState'
      | 'archivedAt'
      | 'projectId'
      | 'projectSource'
      | 'taskId'
    >[]
  > {
    return this.getRepo(txEm).find(
      {
        teamId: slug,
        ...(since === null ? {} : { createdAt: { $gte: since } }),
      },
      {
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        ...(limit === null ? {} : { limit }),
        fields: [
          'id',
          'status',
          'title',
          'createdAt',
          'cwd',
          'remoteState',
          'archivedAt',
          'projectId',
          'projectSource',
          'taskId',
        ],
        disableIdentityMap: true,
      },
    );
  }

  /** How many of a library team's runs, archived ones included, started at or after `since`. */
  async countTeamRunsSince(
    slug: string,
    since: Date,
    txEm?: EntityManager,
  ): Promise<number> {
    return this.getRepo(txEm).count({
      teamId: slug,
      createdAt: { $gte: since },
    });
  }

  /**
   * Every analysis whose source thread no longer exists — what a missed
   * cascade leaves behind (`ThreadAnalysisService.sweepOrphans`).
   */
  async listOrphanedAnalyses(txEm?: EntityManager): Promise<Run[]> {
    const analyses = await this.getRepo(txEm).find(
      { analysisSourceRunId: { $ne: null } },
      { disableIdentityMap: true },
    );
    if (analyses.length === 0) {
      return [];
    }
    const sources = await this.getRepo(txEm).find(
      {
        id: {
          $in: [...new Set(analyses.map((run) => run.analysisSourceRunId!))],
        },
      },
      { fields: ['id'], disableIdentityMap: true },
    );
    const alive = new Set(sources.map((run) => run.id));
    return analyses.filter((run) => !alive.has(run.analysisSourceRunId!));
  }

  /** How many runs are on the desk and how many are archived. */
  async countByShelf(
    txEm?: EntityManager,
  ): Promise<{ active: number; archived: number }> {
    const repo = this.getRepo(txEm);
    const [active, archived] = await Promise.all([
      repo.count({ archivedAt: null }),
      repo.count({ archivedAt: { $ne: null } }),
    ]);
    return { active, archived };
  }

  /** Every run id the table holds, soft-deleted rows included. */
  async allIdsIncludingDeleted(txEm?: EntityManager): Promise<Set<string>> {
    const rows = await this.getRepo(txEm).find(
      {},
      { fields: ['id'], filters: false, disableIdentityMap: true },
    );
    return new Set(rows.map((run) => run.id));
  }

  /**
   * Every ARCHIVED run shelved at or before `cutoff`, oldest first — both kinds.
   *
   * TWO columns rather than whole rows: every one of them is about to be
   * destroyed, so hydrating entities buys nothing and a long archive would load
   * its whole history into the forked EM. The `teamId` rides along because
   * the sweep has to know which teardown a run needs, and asking per id would
   * be a second query for a column this one already touches.
   *
   * It answered CHAT runs alone until team runs became archivable — a limit
   * that then meant the retention window silently did not cover half the shelf.
   *
   * Oldest FIRST, which is the reverse of every other listing here and is the
   * one ordering that degrades well: a sweep interrupted part-way — the daemon
   * quits, the disk fills — has removed the runs furthest past the retention
   * window, so the next sweep resumes rather than starting over on rows it has
   * already reached.
   */
  async archivedRunsBefore(
    cutoff: Date,
    txEm?: EntityManager,
  ): Promise<{ id: string; teamId: string | null }[]> {
    const rows = await this.getRepo(txEm).find(archivedAtOrBefore(cutoff), {
      fields: ['id', 'teamId'],
      orderBy: { archivedAt: 'asc' },
      disableIdentityMap: true,
    });
    return rows.map((run) => ({ id: run.id, teamId: run.teamId }));
  }

  /** How many runs {@link archivedRunsBefore} would answer. */
  async countArchivedBefore(
    cutoff: Date,
    txEm?: EntityManager,
  ): Promise<number> {
    return this.getRepo(txEm).count(archivedAtOrBefore(cutoff));
  }

  /**
   * Who these runs are — never their team copy, which runs to hundreds of KB a run. `'every-team-run'` reads every team run. A run that no
   * longer exists is absent.
   */
  async runFacts(
    runIds: readonly string[] | 'every-team-run',
    txEm?: EntityManager,
  ): Promise<RunFacts[]> {
    const read = async (where: FilterQuery<Run>): Promise<RunFacts[]> =>
      (
        await this.getRepo(txEm).find(where, {
          fields: ['id', 'teamId', 'teamChild', 'agentKind', 'createdAt'],
          disableIdentityMap: true,
        })
      ).map((run) => ({
        id: run.id,
        teamId: run.teamId,
        teamChild: run.teamChild,
        agentKind: run.agentKind,
        createdAt: run.createdAt,
      }));
    if (runIds === 'every-team-run') {
      return read({ teamId: { $ne: null } });
    }
    const facts: RunFacts[] = [];
    for (const batch of idBatches(runIds)) {
      facts.push(...(await read({ id: { $in: batch } })));
    }
    return facts;
  }

  /** {@link runFacts} plus the project and the kind of thread, for the usage counters. A run that no longer exists is absent. */
  async usageFacts(
    runIds: readonly string[],
    txEm?: EntityManager,
  ): Promise<RunUsageFacts[]> {
    const facts: RunUsageFacts[] = [];
    for (const batch of idBatches(runIds)) {
      const rows = await this.getRepo(txEm).find(
        { id: { $in: batch } },
        { fields: [...USAGE_FACT_FIELDS], disableIdentityMap: true },
      );
      facts.push(...rows.map(usageFactsOf));
    }
    return facts;
  }

  /**
   * {@link usageFacts} of every live run created at or after `from` that
   * carries an analysis source or an analysed team — the thread and team
   * analyses and the lessons runs, whichever `kind` each reads as. No index
   * holds those columns and they sit behind a run's instruction texts, so the
   * scan runs off the event loop and sees committed rows only.
   */
  async analysisUsageFacts(from: Date): Promise<RunUsageFacts[]> {
    const rows = await readOffThread(
      this.em,
      this.em
        .fork()
        .getKysely<AnalysisFactsDatabase>({ convertValues: false })
        .selectFrom('runs')
        .select([
          'id',
          'team_id',
          'agent_kind',
          'created_at',
          'project_id',
          'analysis_purpose',
          'analysis_source_run_id',
          'analysis_team_slug',
          'edits_team_slug',
          'edits_project_id',
          'command_center',
        ])
        .where('deleted_at', 'is', null)
        .where('created_at', '>=', from.getTime())
        .where((eb) =>
          eb.or([
            eb('analysis_source_run_id', 'is not', null),
            eb('analysis_team_slug', 'is not', null),
          ]),
        ),
    );
    return rows.map((row) =>
      usageFactsOf({
        id: row.id,
        teamId: row.team_id,
        agentKind: row.agent_kind,
        createdAt: new Date(row.created_at),
        projectId: row.project_id,
        analysisPurpose: row.analysis_purpose,
        analysisSourceRunId: row.analysis_source_run_id,
        analysisTeamSlug: row.analysis_team_slug,
        editsTeamSlug: row.edits_team_slug,
        editsProjectId: row.edits_project_id,
        commandCenter: Boolean(row.command_center),
      }),
    );
  }

  /**
   * The SHARED team each of these runs started from (`baseTeamSnapshotOf`:
   * `Run.teamBaseSnapshot`, else `Run.teamSnapshot`), by run id — what a team
   * version is hashed over; a run that no longer exists is absent.
   */
  async baseTeamSnapshots(
    runIds: readonly string[],
    txEm?: EntityManager,
  ): Promise<Map<string, string | null>> {
    const out = new Map<string, string | null>();
    for (const batch of idBatches(runIds)) {
      const rows = await this.getRepo(txEm).find(
        { id: { $in: batch } },
        {
          fields: ['id', 'teamSnapshot', 'teamBaseSnapshot'],
          disableIdentityMap: true,
        },
      );
      for (const run of rows) {
        out.set(run.id, baseTeamSnapshotOf(run));
      }
    }
    return out;
  }

  /**
   * What a system digest needs of these runs: their kind, place and title.
   * A run that no longer exists is absent. Earlier system analyses are read
   * among geniro's own threads, capped with them.
   */
  async digestFactsOf(
    runIds: readonly string[],
    txEm?: EntityManager,
  ): Promise<DigestRunFacts[]> {
    const rows: DigestRunFacts[] = [];
    const slice = eventLoopSlicer();
    for (const batch of idBatches([...new Set(runIds)], DIGEST_RUNS_PER_READ)) {
      const found = await this.getRepo(txEm ?? this.em.fork()).find(
        { id: { $in: batch } },
        { fields: [...DIGEST_RUN_FIELDS], disableIdentityMap: true },
      );
      rows.push(...found);
      await slice();
    }
    return rows;
  }

  /**
   * What a project's queue read needs of these runs: never their team copies,
   * which the whole row carries and the read repeats on every tick and board
   * change. A run that no longer exists is absent.
   */
  async queueFactsOf(
    runIds: readonly string[],
    txEm?: EntityManager,
  ): Promise<QueueRunFacts[]> {
    const rows: QueueRunFacts[] = [];
    for (const batch of idBatches([...new Set(runIds)])) {
      rows.push(
        ...(await this.getRepo(txEm).find(
          { id: { $in: batch } },
          { fields: [...QUEUE_RUN_FIELDS], disableIdentityMap: true },
        )),
      );
    }
    return rows;
  }

  /** Of these runs, those holding a user flag or a recorded outcome, with both. */
  async askedFactsOf(
    runIds: readonly string[],
    txEm?: EntityManager,
  ): Promise<Pick<Run, 'id' | 'userFlag' | 'threadOutcome'>[]> {
    const em = txEm ?? this.em.fork();
    const rows: Pick<Run, 'id' | 'userFlag' | 'threadOutcome'>[] = [];
    for (const batch of idBatches([...new Set(runIds)])) {
      rows.push(
        ...(await this.getRepo(em).find(
          {
            id: { $in: batch },
            $or: [
              { userFlag: { $ne: null } },
              { threadOutcome: { $ne: null } },
            ],
          },
          {
            fields: ['id', 'userFlag', 'threadOutcome'],
            disableIdentityMap: true,
          },
        )),
      );
    }
    return rows;
  }

  /** Of these runs, those on the desk whose flag or outcome names a merge. */
  async askingToMergeOf(
    runIds: readonly string[],
    txEm?: EntityManager,
  ): Promise<Run[]> {
    const em = txEm ?? this.em.fork();
    const rows: Run[] = [];
    const names = '%"action":"merge"%';
    for (const batch of idBatches([...new Set(runIds)])) {
      rows.push(
        ...(await this.getRepo(em).find(
          {
            id: { $in: batch },
            archivedAt: null,
            $or: [
              { userFlag: { $like: names } },
              { threadOutcome: { $like: names } },
            ],
          },
          { disableIdentityMap: true },
        )),
      );
    }
    return rows;
  }

  /** The runs not archived whose folder is `root` or below it, by path alone. */
  async placedUnder(
    root: string,
    txEm?: EntityManager,
  ): Promise<PlacedRunFacts[]> {
    const forms = [
      ...new Set([root, root.normalize('NFC'), root.normalize('NFD')]),
    ];
    const rows = await this.getRepo(txEm).find(
      {
        archivedAt: null,
        $or: forms.flatMap((form) => [
          { cwd: form },
          { cwd: { $like: `${form}/%` } },
        ]),
      },
      { fields: [...PLACED_RUN_FIELDS], disableIdentityMap: true },
    );
    return rows.filter((run) =>
      forms.some((form) => run.cwd === form || run.cwd?.startsWith(`${form}/`)),
    );
  }

  /** The titles of these runs that still exist, by id. */
  async titlesOf(
    runIds: readonly string[],
    txEm?: EntityManager,
  ): Promise<Map<string, string | null>> {
    const out = new Map<string, string | null>();
    for (const batch of idBatches([...new Set(runIds)])) {
      const rows = await this.getRepo(txEm).find(
        { id: { $in: batch } },
        { fields: ['id', 'title'], disableIdentityMap: true },
      );
      for (const run of rows) {
        out.set(run.id, run.title);
      }
    }
    return out;
  }

  /** The CLI and account each of these runs names; a run with no agent is left out. */
  async accountsOf(
    runIds: readonly string[],
    txEm?: EntityManager,
  ): Promise<Map<string, { agentKind: AgentKind; configDir: string | null }>> {
    const out = new Map<
      string,
      { agentKind: AgentKind; configDir: string | null }
    >();
    for (const batch of idBatches([...new Set(runIds)])) {
      const rows = await this.getRepo(txEm).find(
        { id: { $in: batch } },
        {
          fields: ['id', 'agentKind', 'configDir'],
          disableIdentityMap: true,
        },
      );
      for (const { id, agentKind, configDir } of rows) {
        if (agentKind !== null) {
          out.set(id, { agentKind, configDir });
        }
      }
    }
    return out;
  }

  /** Which of these runs still exist. */
  async existingIds(
    runIds: readonly string[],
    txEm?: EntityManager,
  ): Promise<Set<string>> {
    const out = new Set<string>();
    for (const batch of idBatches([...new Set(runIds)])) {
      const rows = await this.getRepo(txEm).find(
        { id: { $in: batch } },
        { fields: ['id'], disableIdentityMap: true },
      );
      for (const run of rows) {
        out.add(run.id);
      }
    }
    return out;
  }

  /** What says whether a chat still works or waits, without its team copies. */
  async holdFactsOf(
    runId: string,
    txEm?: EntityManager,
  ): Promise<Pick<
    Run,
    | 'id'
    | 'status'
    | 'pendingQuestion'
    | 'archivedAt'
    | 'location'
    | 'remoteState'
  > | null> {
    return this.getRepo(txEm).findOne(
      { id: runId },
      {
        fields: [
          'id',
          'status',
          'pendingQuestion',
          'archivedAt',
          'location',
          'remoteState',
        ],
        disableIdentityMap: true,
      },
    );
  }

  /**
   * Retitle a run only while its title is still `expected`, and report whether
   * that held.
   *
   * The predicate is the whole point, and it is why auto-naming cannot go
   * through `updateById`: that reads the row, assigns, and flushes, so the write
   * is decided by a snapshot taken before the title was resolved — and resolving
   * one is slow (a `node_state` read, a session-store read, a transcript read).
   * A `PATCH /v1/chats/:runId` rename landing inside that window would be
   * overwritten by a name the user never chose, invisibly: nothing announces the
   * loss, and the screen keeps showing their title until the next listing.
   *
   * `expected: null` claims an unnamed run; a string replaces one auto-name with
   * a better one and refuses if the user has since renamed it. Answering `false`
   * is a real outcome rather than a failure — the run has a name, just not the
   * one this call assumed — and the caller uses it to withhold the announce, so
   * a title that lost the race is never broadcast either.
   */
  async retitle(
    runId: string,
    title: string,
    expected: string | null,
    txEm?: EntityManager,
  ): Promise<boolean> {
    const written = await this.getRepo(txEm).nativeUpdate(
      { id: runId, title: expected },
      { title },
    );
    return written > 0;
  }

  /**
   * Move a run to another working folder, only while it still names `from`:
   * false when another writer moved it first. Bookkeeping, not activity.
   * `start` replaces the commit the changes chip counts from (null clears it,
   * since it says nothing about a folder the run did not start in), and
   * `workplace` says what the new folder is to the run's card.
   */
  async rehome(
    runId: string,
    from: string,
    to: string,
    start: Pick<Run, 'startSha' | 'startDirty' | 'workplace'>,
    txEm?: EntityManager,
  ): Promise<boolean> {
    const em = txEm ?? this.em;
    const data: Partial<Run> = { cwd: to, ...start };
    const written = await em.nativeUpdate(Run, { id: runId, cwd: from }, data);
    if (written > 0) {
      this.patchManaged(em, runId, data);
    }
    return written > 0;
  }

  /**
   * File how full this run's context window is, as the CLI just reported it.
   *
   * A bare `nativeUpdate` rather than `updateById`, and for the ordinary reason
   * rather than `retitle`'s: this fires once per main-thread model response, so
   * it must not read the row, hydrate an entity and flush it — nothing here
   * needs the row's other columns, and loading them would put a whole run entity
   * through the identity map several times a minute.
   *
   * Each half is written only when the reading HAS it, and neither is ever
   * cleared. A reading that carries no window has said nothing about the
   * model's, and overwriting a real denominator with silence leaves the ring a
   * numerator it cannot divide; the mirror image holds for the count. That is
   * also why both are optional rather than one call per pair — claude reports
   * the count on every assistant line and the window on its result line alone,
   * so the two genuinely arrive apart.
   */
  async rememberContext(
    runId: string,
    reading: ContextLevel,
    txEm?: EntityManager,
  ): Promise<void> {
    const data: Partial<Run> = {};
    if (positive(reading.contextTokens)) {
      data.contextTokens = reading.contextTokens;
      data.contextEstimated = reading.contextEstimated === true ? true : null;
    }
    if (positive(reading.contextWindowTokens)) {
      data.contextWindowTokens = reading.contextWindowTokens;
    }
    if (Object.keys(data).length === 0) {
      return;
    }
    await this.getRepo(txEm).nativeUpdate({ id: runId }, data);
  }

  /**
   * Add one turn's worked milliseconds and tool count to this chat's running
   * totals — the run-level twin of `NodeStateDao.rememberWork`, and the
   * accumulating counterpart of {@link rememberContext} above.
   *
   * That one records a LEVEL and overwrites; these are TOTALS, so every write
   * is a fraction of the answer and overwriting would report the last turn's
   * work as the chat's whole history.
   *
   * Read-modify-write rather than a SQL increment, on the same reasoning its
   * node-level twin states: a chat's turns are serialized — one turn per run at
   * a time, enforced by the session registry's own busy check — so the two
   * writes that can touch this row never overlap. A second concurrent writer
   * would need a real increment.
   *
   * Neither figure is cleared by a turn that omits it: a CLI reporting no
   * timing must not erase the time already counted, which is the ordinary case
   * on every ACP agent.
   */
  async rememberWork(
    runId: string,
    workedMs: number | null,
    toolCalls: number | null,
    txEm?: EntityManager,
  ): Promise<void> {
    if (!positive(workedMs) && !positive(toolCalls)) {
      return;
    }
    const row = await this.getRepo(txEm).findOne(
      { id: runId },
      { disableIdentityMap: true },
    );
    if (row === null) {
      return;
    }
    const data: Partial<Run> = {};
    if (positive(workedMs)) {
      data.workedMs = (row.workedMs ?? 0) + workedMs;
    }
    if (positive(toolCalls)) {
      data.toolCalls = (row.toolCalls ?? 0) + toolCalls;
    }
    await this.getRepo(txEm).nativeUpdate({ id: runId }, data);
  }

  /**
   * Raise the chat's `heldMs` and `unfinishedMs` to these figures where it
   * holds less — never lower them: `HeldWorkService` recomputes the whole run
   * each time, so the larger figure is always the newer one.
   */
  async rememberAdjustments(
    runId: string,
    figures: WorkAdjustments,
    txEm?: EntityManager,
  ): Promise<void> {
    for (const field of WORK_ADJUSTMENT_FIELDS) {
      const value = figures[field];
      if (value > 0) {
        await this.getRepo(txEm).nativeUpdate(
          { id: runId, $or: [{ [field]: null }, { [field]: { $lt: value } }] },
          { [field]: value },
        );
      }
    }
  }

  /**
   * Move this chat's prompt-cache expiry on to `at` plus the cache's lifetime,
   * as one of its turns ends.
   *
   * `reported` is the lifetime the turn itself reported, with its reason; a
   * turn that reported none — a Stop, a failure, a turn that wrote nothing to
   * the cache — still kept the cache warm with its requests, so the lifetime
   * the run last stated is used instead, and the reason stored with it is kept.
   * A run that has never stated one is left untouched: an expiry nobody
   * measured would put a warning on a CLI with no prompt cache.
   */
  async rememberPromptCache(
    runId: string,
    reported: {
      ttlMs: number | null;
      reason: PromptCacheTtlReason | null;
    },
    at: Date,
    txEm?: EntityManager,
  ): Promise<void> {
    if (positive(reported.ttlMs)) {
      await this.getRepo(txEm).nativeUpdate(
        { id: runId },
        {
          promptCacheTtlMs: reported.ttlMs,
          promptCacheTtlReason: reported.reason,
          promptCacheExpiresAt: new Date(at.getTime() + reported.ttlMs),
        },
      );
      return;
    }
    const row = await this.getRepo(txEm).findOne(
      { id: runId },
      { disableIdentityMap: true },
    );
    if (row === null || !positive(row.promptCacheTtlMs)) {
      return;
    }
    await this.getRepo(txEm).nativeUpdate(
      { id: runId },
      {
        promptCacheExpiresAt: new Date(at.getTime() + row.promptCacheTtlMs),
      },
    );
  }

  /**
   * The run's CURRENT worked-time and tool-count totals.
   *
   * Read for the settle announce alone (`writeRunStatus`), which is what keeps
   * a client's copy of these columns from freezing at the moment it fetched the
   * run. They are TOTALS the daemon accumulates per turn, so unlike `status` or
   * `title` a client cannot derive the new value from the event that changed
   * it — and nothing else refreshes the row between full listings.
   *
   * `disableIdentityMap` for the reason {@link rememberWork} needs it: that
   * write is a `nativeUpdate`, which the identity map never sees, so a cached
   * entity would answer with the totals as they stood before this very turn.
   */
  async readWork(
    runId: string,
    txEm?: EntityManager,
  ): Promise<SettleFigures | null> {
    const row = await this.getRepo(txEm).findOne(
      { id: runId },
      { disableIdentityMap: true },
    );
    if (row === null) {
      return null;
    }
    return {
      workedMs: row.workedMs,
      heldMs: row.heldMs,
      unfinishedMs: row.unfinishedMs,
      toolCalls: row.toolCalls,
      // Moved by every turn's ending, so it rides the same read: the settle is
      // the only moment it changes, and nothing else refreshes a client's row.
      promptCacheExpiresAt: row.promptCacheExpiresAt,
      promptCacheTtlMs: row.promptCacheTtlMs,
      promptCacheTtlReason: row.promptCacheTtlReason,
    };
  }

  /**
   * Every run whose pull-request marker was reached under a capture rule other
   * than `version`, never-scanned runs included, newest first.
   */
  async listOutdatedPullRequestScans(
    version: number,
    txEm?: EntityManager,
  ): Promise<Run[]> {
    return this.getRepo(txEm).find(
      {
        $or: [
          { pullRequestsScanVersion: null },
          { pullRequestsScanVersion: { $ne: version } },
        ],
      },
      { orderBy: { createdAt: 'desc' }, disableIdentityMap: true },
    );
  }

  /**
   * Every run created before `before`, with the fields the memory usage
   * backfill reads: its memory index and whether its payload columns are
   * stamped.
   */
  async listCreatedBefore(
    before: Date,
    txEm?: EntityManager,
  ): Promise<
    Pick<Run, 'id' | 'createdAt' | 'memoryIndex' | 'payloadRefsVersion'>[]
  > {
    return this.getRepo(txEm).find(
      { createdAt: { $lt: before } },
      {
        fields: ['id', 'createdAt', 'memoryIndex', 'payloadRefsVersion'],
        orderBy: { createdAt: 'asc' },
        disableIdentityMap: true,
      },
    );
  }

  /**
   * Every run whose rows were not all stamped with their payload columns under
   * `version`, newest first — the threads opened next are stamped soonest.
   * Archived runs included: unarchiving reads them again.
   */
  async listUnstampedPayloadRefs(
    version: number,
    txEm?: EntityManager,
  ): Promise<string[]> {
    const rows = await this.getRepo(txEm).find(
      {
        $or: [
          { payloadRefsVersion: null },
          { payloadRefsVersion: { $ne: version } },
        ],
      },
      {
        fields: ['id'],
        orderBy: { createdAt: 'desc' },
        disableIdentityMap: true,
      },
    );
    return rows.map((run) => run.id);
  }

  /** Bookkeeping, not activity: a bare `nativeUpdate`, like {@link setResetWakes}. */
  async markPayloadRefs(
    runId: string,
    version: number,
    txEm?: EntityManager,
  ): Promise<void> {
    await this.getRepo(txEm).nativeUpdate(
      { id: runId },
      { payloadRefsVersion: version },
    );
  }

  /**
   * Every run with its newest item seq (soft-deleted rows included, -1 for a
   * run with none) and the seq the boot reconcile last recorded for it. One
   * index-only lookup per run.
   */
  async reconcileMarks(
    txEm?: EntityManager,
  ): Promise<
    { runId: string; newestSeq: number; reconciledThroughSeq: number | null }[]
  > {
    const rows = await (txEm ?? this.em.fork())
      .getKysely<ChatTextDatabase>({ convertValues: false })
      .selectFrom('runs')
      .select((eb) => [
        'runs.id',
        'runs.reconciled_through_seq',
        eb
          .selectFrom('items')
          .select((sub) => sub.fn.max('items.seq').as('seq'))
          .whereRef('items.run_id', '=', 'runs.id')
          .as('newest_seq'),
      ])
      .execute();
    return rows.map((row) => ({
      runId: row.id,
      newestSeq:
        row.newest_seq === null || row.newest_seq === undefined
          ? -1
          : Number(row.newest_seq),
      reconciledThroughSeq: row.reconciled_through_seq,
    }));
  }

  /** Bookkeeping, not activity: a bare `nativeUpdate`, like {@link setResetWakes}. */
  async markReconciledThrough(
    runId: string,
    seq: number,
    txEm?: EntityManager,
  ): Promise<void> {
    await this.getRepo(txEm).nativeUpdate(
      { id: runId },
      { reconciledThroughSeq: seq },
    );
  }

  /**
   * Which pull requests each of these runs OPENED, keyed by run id.
   *
   * ONE query for a whole board. The tasks module draws a card's pull requests
   * as the result of the work done on it, and a card names a run — so asking
   * per card would be a query per card on every listing, for a column almost
   * every one of them has nothing in.
   *
   * A run with none is ABSENT from the map rather than present with an empty
   * list, which is what lets the caller read a miss as "none": a task pointing
   * at a run that has since been deleted has to answer the same way as one
   * whose transcript opened nothing, and neither is a state worth a branch.
   *
   * `disableIdentityMap` on {@link listChats}' reasoning — a read-only path
   * over rows nothing here will write.
   */
  async pullRequestsOf(
    runIds: readonly string[],
    txEm?: EntityManager,
  ): Promise<Map<string, RunPullRequest[]>> {
    const ids = [...new Set(runIds)];
    if (ids.length === 0) {
      return new Map();
    }
    const rows = await this.getRepo(txEm).find(
      { id: { $in: ids } },
      {
        // The column and its key: `pullRequests` is JSON TEXT and the rest of a
        // run row is most of what the chat list reads.
        fields: ['id', 'pullRequests'],
        disableIdentityMap: true,
      },
    );
    return pullRequestsByRun(rows);
  }

  /** The threads that opened the GitHub pull request at `path` (`owner/name/pull/12`), archived ones too. */
  async openersOfPullRequest(
    path: string,
    txEm?: EntityManager,
  ): Promise<RunProjectRow[]> {
    const address = `github.com/${path}"`.toLowerCase();
    const rows = await this.getRepo(txEm).find(
      { pullRequests: { $like: `%${address}%` } },
      {
        fields: [...PROJECT_COLUMNS, 'pullRequests'],
        disableIdentityMap: true,
      },
    );
    // A `_` in a repository's name matches any character in the search above.
    return rows.filter(({ pullRequests }) =>
      pullRequests?.toLowerCase().includes(address),
    );
  }

  /** What a run's project is read from, without the team copies beside it. */
  async projectColumnsOf(
    id: string,
    txEm?: EntityManager,
  ): Promise<RunProjectRow | null> {
    return this.getRepo(txEm).findOne(
      { id },
      { fields: PROJECT_COLUMNS, disableIdentityMap: true },
    );
  }

  async boardFactsOf(
    runIds: readonly string[],
    txEm?: EntityManager,
  ): Promise<{
    pullRequests: Map<string, RunPullRequest[]>;
    stages: Map<string, TaskStageLine>;
    proofs: Map<string, GoalProofCount>;
    archived: Set<string>;
    workplaces: Map<string, TaskRunPlace>;
  }> {
    const stages = new Map<string, TaskStageLine>();
    const proofs = new Map<string, GoalProofCount>();
    const archived = new Set<string>();
    const workplaces = new Map<string, TaskRunPlace>();
    const ids = [...new Set(runIds)];
    if (ids.length === 0) {
      return { pullRequests: new Map(), stages, proofs, archived, workplaces };
    }
    const rows = await this.getRepo(txEm).find(
      { id: { $in: ids } },
      {
        fields: [
          'id',
          'pullRequests',
          'stageProgress',
          'goals',
          'archivedAt',
          'taskId',
          'cwd',
          'workplace',
        ],
        disableIdentityMap: true,
      },
    );
    for (const row of rows) {
      if (row.archivedAt !== null) {
        archived.add(row.id);
      }
      const progress = readRunStageProgress(row.stageProgress);
      if (progress !== null) {
        stages.set(row.id, stageLineOf(progress));
      }
      const proof = proofCountOf(readRunGoals(row.goals));
      if (proof !== null) {
        proofs.set(row.id, proof);
      }
      const workplace = workplaceOf(row);
      if (workplace !== null) {
        workplaces.set(row.id, workplace);
      }
    }
    return {
      pullRequests: pullRequestsByRun(rows),
      stages,
      proofs,
      archived,
      workplaces,
    };
  }

  /**
   * Drop the run's context COUNT, because a compaction has just made it
   * describe a conversation that is gone.
   *
   * The one write that clears what {@link rememberContext} refuses to clear,
   * and it is a separate method for exactly that reason: there, an absent
   * figure means the reading said nothing about it; here, geniro knows the
   * figure is wrong. Only the count — the WINDOW is a property of the model
   * and a compaction does not change it, so clearing it would leave a later
   * numerator with nothing to divide by.
   *
   * Nulling rather than replacing, because there is no replacement to write: a
   * compaction geniro performed itself has not run yet (its summary reaches the
   * CLI on the NEXT turn), and one the CLI performed did not always say what it
   * left behind. Inventing the figure is the single thing a context meter must
   * never do.
   */
  async forgetContext(runId: string, txEm?: EntityManager): Promise<void> {
    await this.getRepo(txEm).nativeUpdate(
      { id: runId },
      { contextTokens: null, contextEstimated: null },
    );
  }

  /**
   * Record — or, with null, forget — the DEFERRED question card this run is
   * parked on (`Run.pendingQuestion`).
   *
   * A bare `nativeUpdate` on `contextTokens`' own terms: it is a LEVEL rather
   * than a total, so the newest write is the whole truth and one that lands on
   * a run already torn down harmlessly matches nothing.
   */
  async setPendingQuestion(
    runId: string,
    value: string | null,
    txEm?: EntityManager,
  ): Promise<void> {
    await this.getRepo(txEm).nativeUpdate(
      { id: runId },
      { pendingQuestion: value },
    );
  }

  async setUndeliveredAnswers(
    runId: string,
    value: string | null,
    txEm?: EntityManager,
  ): Promise<void> {
    await this.getRepo(txEm).nativeUpdate(
      { id: runId },
      { undeliveredAnswers: value },
    );
  }

  async listRunsWithUndeliveredAnswers(txEm?: EntityManager): Promise<Run[]> {
    return this.getRepo(txEm).find(
      { undeliveredAnswers: { $ne: null } },
      { disableIdentityMap: true },
    );
  }

  /** The card block of every run a card ever had, archived ones included. */
  async listTaskInstructions(
    taskId: string,
    txEm?: EntityManager,
  ): Promise<
    { id: string; location: string | null; taskInstructions: string }[]
  > {
    const rows = await this.getRepo(txEm).find(
      { taskId, taskInstructions: { $ne: null } },
      {
        fields: ['id', 'location', 'taskInstructions'],
        disableIdentityMap: true,
      },
    );
    return rows.map(({ id, location, taskInstructions }) => ({
      id,
      location,
      taskInstructions: taskInstructions ?? '',
    }));
  }

  /** The threads of cards that work on other machines, with the block each was last known to have. */
  async cardThreadsElsewhere(): Promise<
    { id: string; taskId: string; location: string; taskInstructions: string }[]
  > {
    const rows = await this.getRepo(this.em.fork()).find(
      {
        location: { $ne: null },
        taskId: { $ne: null },
        taskInstructions: { $ne: null },
      },
      {
        fields: ['id', 'taskId', 'location', 'taskInstructions'],
        disableIdentityMap: true,
      },
    );
    return rows.map(({ id, taskId, location, taskInstructions }) => ({
      id,
      taskId: taskId ?? '',
      location: location ?? '',
      taskInstructions: taskInstructions ?? '',
    }));
  }

  /**
   * Write a team run's card block (`Run.taskInstructions`), which the
   * executor reads at each pass; a chat's goes through
   * `ChatService.updateSettings`.
   */
  async setTaskInstructions(
    runId: string,
    value: string | null,
    txEm?: EntityManager,
  ): Promise<void> {
    await this.getRepo(txEm).nativeUpdate(
      { id: runId },
      { taskInstructions: value?.trim() || null },
    );
  }

  /**
   * Rewrite the deferred cards this run is parked on, but only if the column
   * still holds exactly `expected` — the text the caller just read. Answers
   * whether it did.
   *
   * A compare-and-swap rather than {@link setPendingQuestion}'s bare write:
   * another card may be put up or answered between the read and the write, and
   * losing that change would leave a card on screen with nothing to bring it
   * back after a restart, or bring an answered one back.
   */
  async replacePendingQuestionIf(
    runId: string,
    expected: string | null,
    value: string | null,
    txEm?: EntityManager,
  ): Promise<boolean> {
    const replaced = await this.getRepo(txEm).nativeUpdate(
      { id: runId, pendingQuestion: expected },
      { pendingQuestion: value },
    );
    return replaced > 0;
  }

  /**
   * Record — or, with null, forget — the usage-limit continues geniro has
   * promised this run and not yet made (`Run.resetWakes`).
   *
   * A bare `nativeUpdate` for the reason {@link setPendingQuestion} gives: the
   * newest write is the whole list, and one landing on a run already torn down
   * harmlessly matches nothing.
   */
  async setResetWakes(
    runId: string,
    value: string | null,
    txEm?: EntityManager,
  ): Promise<void> {
    await this.getRepo(txEm).nativeUpdate({ id: runId }, { resetWakes: value });
  }

  /** Link a run to the schedule fire that opened it (`Run.scheduleId`). */
  async linkSchedule(
    runId: string,
    scheduleId: string,
    fireId: string,
    txEm?: EntityManager,
  ): Promise<void> {
    await this.getRepo(txEm).nativeUpdate(
      { id: runId },
      { scheduleId, scheduleFireId: fireId },
    );
  }

  /**
   * Every run holding a promised continue — what the boot rehydration reads,
   * so a daemon restart before the reset does not drop the promise. Archived
   * runs INCLUDED: they hold a promise nothing will keep, and the rehydration
   * is what writes it off.
   */
  async listRunsWithResetWakes(txEm?: EntityManager): Promise<Run[]> {
    return this.getRepo(txEm).find(
      { resetWakes: { $ne: null } },
      { disableIdentityMap: true },
    );
  }

  /**
   * Record — or, with null, forget — what the daemon still owes a run after
   * an update or a restart cut it off (`Run.restartContinuation`). A bare
   * `nativeUpdate`, like {@link setResetWakes}: the newest write is the whole
   * record, and it must not move `updatedAt`.
   */
  async setRestartContinuation(
    runId: string,
    value: string | null,
    txEm?: EntityManager,
  ): Promise<void> {
    await this.getRepo(txEm).nativeUpdate(
      { id: runId },
      { restartContinuation: value },
    );
  }

  /**
   * Forget every chat's continuation record at once — only the chats
   * `profileId` started when one is named, so a copied chat keeps its record.
   */
  async clearChatRestartContinuations(
    profileId?: string,
    txEm?: EntityManager,
  ): Promise<void> {
    await this.getRepo(txEm).nativeUpdate(
      {
        restartContinuation: { $ne: null },
        teamId: null,
        ...(profileId === undefined ? {} : { profileId }),
      },
      { restartContinuation: null },
    );
  }

  /** Those of `runIds` stamped as `profileId`'s, in their order. */
  async idsStampedBy(
    profileId: string,
    runIds: readonly string[],
    txEm?: EntityManager,
  ): Promise<string[]> {
    if (runIds.length === 0) {
      return [];
    }
    const rows = await (txEm ?? this.em).find(
      Run,
      { id: { $in: [...runIds] }, profileId },
      { fields: ['id'], disableIdentityMap: true },
    );
    const owned = new Set(rows.map((row) => row.id));
    return runIds.filter((id) => owned.has(id));
  }

  /** Ids of the runs carrying no profile stamp. */
  async unstampedIds(txEm?: EntityManager): Promise<string[]> {
    const rows = await (txEm ?? this.em).find(
      Run,
      { profileId: null },
      { fields: ['id'], disableIdentityMap: true },
    );
    return rows.map((row) => row.id);
  }

  /**
   * Stamp the unstamped runs as `profileId`'s — every one, or only those of
   * `only`. A bare `nativeUpdate`, so no run's `updatedAt` moves.
   */
  async stampUnstamped(
    profileId: string,
    only?: readonly string[],
    txEm?: EntityManager,
  ): Promise<void> {
    if (only !== undefined && only.length === 0) {
      return;
    }
    await (txEm ?? this.em).nativeUpdate(
      Run,
      only === undefined
        ? { profileId: null }
        : { profileId: null, id: { $in: [...only] } },
      { profileId },
    );
  }

  /** The chats kept here as a copy of another machine's. */
  async listCopies(
    txEm?: EntityManager,
  ): Promise<Pick<Run, 'id' | 'title' | 'archivedAt' | 'remoteState'>[]> {
    return this.getRepo(txEm).find(
      { location: { $like: `${MACHINE_LOCATION_PREFIX}%` } },
      {
        fields: ['id', 'title', 'archivedAt', 'remoteState'],
        disableIdentityMap: true,
      },
    );
  }

  /** Every run the daemon still owes a continuation — what the drain reads. */
  async listRunsWithRestartContinuation(txEm?: EntityManager): Promise<Run[]> {
    return this.getRepo(txEm).find(
      { restartContinuation: { $ne: null } },
      { disableIdentityMap: true },
    );
  }

  /**
   * Replace a run's {@link Run.unrecordedSpend}. A bare `nativeUpdate`, like
   * {@link setResetWakes}: it is bookkeeping about money, not activity in the
   * thread, so it must not move `updatedAt`.
   */
  async setUnrecordedSpend(
    runId: string,
    value: string | null,
    txEm?: EntityManager,
  ): Promise<void> {
    await this.getRepo(txEm).nativeUpdate(
      { id: runId },
      { unrecordedSpend: value },
    );
  }

  /** One run's {@link Run.unrecordedSpend}, or null for a run that is gone. */
  async unrecordedSpendOf(
    runId: string,
    txEm?: EntityManager,
  ): Promise<string | null> {
    const row = await this.getRepo(txEm).findOne(
      { id: runId },
      { fields: ['unrecordedSpend'], disableIdentityMap: true },
    );
    return row?.unrecordedSpend ?? null;
  }

  /** Replace a run's {@link Run.unmeasuredContext}, leaving `updatedAt` alone. */
  async setUnmeasuredContext(
    runId: string,
    value: string | null,
    txEm?: EntityManager,
  ): Promise<void> {
    await this.getRepo(txEm).nativeUpdate(
      { id: runId },
      { unmeasuredContext: value },
    );
  }

  async listRunsWithUnmeasuredContext(
    txEm?: EntityManager,
  ): Promise<Pick<Run, 'id' | 'unmeasuredContext'>[]> {
    const rows = await this.getRepo(txEm).find(
      { unmeasuredContext: { $ne: null } },
      { fields: ['id', 'unmeasuredContext'], disableIdentityMap: true },
    );
    return rows.map((row) => ({
      id: row.id,
      unmeasuredContext: row.unmeasuredContext,
    }));
  }

  /** Replace a run's {@link Run.delegateSpend}, leaving `updatedAt` alone. */
  async setDelegateSpend(
    runId: string,
    value: string | null,
    txEm?: EntityManager,
  ): Promise<void> {
    await this.getRepo(txEm).nativeUpdate(
      { id: runId },
      { delegateSpend: value },
    );
  }

  /** One run's {@link Run.delegateSpend}, or null for a run that is gone. */
  async delegateSpendOf(
    runId: string,
    txEm?: EntityManager,
  ): Promise<string | null> {
    const row = await this.getRepo(txEm).findOne(
      { id: runId },
      { fields: ['delegateSpend'], disableIdentityMap: true },
    );
    return row?.delegateSpend ?? null;
  }

  /** Every run with spend outstanding — what the boot rehydration seeds from. */
  async listRunsWithUnrecordedSpend(
    txEm?: EntityManager,
  ): Promise<Pick<Run, 'id' | 'unrecordedSpend'>[]> {
    const rows = await this.getRepo(txEm).find(
      { unrecordedSpend: { $ne: null } },
      { fields: ['id', 'unrecordedSpend'], disableIdentityMap: true },
    );
    return rows.map((row) => ({
      id: row.id,
      unrecordedSpend: row.unrecordedSpend,
    }));
  }

  /**
   * Every run parked on a deferred question card — what the boot rehydration
   * reads.
   *
   * Over `runs` rather than `items`, which is the whole reason the column
   * exists: this is one query against a table with a row per conversation,
   * where the transcript-side answer is a scan per run over the largest table
   * in the database.
   */
  async listRunsWithPendingQuestion(txEm?: EntityManager): Promise<Run[]> {
    return this.getRepo(txEm).find(
      { pendingQuestion: { $ne: null } },
      { disableIdentityMap: true },
    );
  }

  /**
   * Record — or, with null, forget — the standing team proposal card
   * (`Run.pendingTeamProposal`), on {@link setPendingQuestion}'s terms.
   */
  async setPendingTeamProposal(
    runId: string,
    value: string | null,
    txEm?: EntityManager,
  ): Promise<void> {
    await this.getRepo(txEm).nativeUpdate(
      { id: runId },
      { pendingTeamProposal: value },
    );
  }

  /** Every run with a call accepted and not started yet — read once after listen. */
  async listRunsWithPendingAgentCalls(txEm?: EntityManager): Promise<Run[]> {
    return this.getRepo(txEm).find(
      { pendingAgentCalls: { $ne: null } },
      { disableIdentityMap: true },
    );
  }

  /** Every chat whose user turned down a suggestion to split the work — read once after listen. */
  async listRunsDecliningAgents(txEm?: EntityManager): Promise<Run[]> {
    return this.getRepo(txEm).find(
      { agentSuggestionsDeclinedAt: { $ne: null }, archivedAt: null },
      { disableIdentityMap: true },
    );
  }

  /** Every chat with agents under it in the list — read once after listen. */
  async listRunsWithAgentRows(txEm?: EntityManager): Promise<Run[]> {
    return this.getRepo(txEm).find(
      { agentRows: { $ne: null } },
      { disableIdentityMap: true },
    );
  }

  /** Every run standing on a team proposal card — the boot rehydration's read. */
  async listRunsWithPendingTeamProposal(txEm?: EntityManager): Promise<Run[]> {
    return this.getRepo(txEm).find(
      { pendingTeamProposal: { $ne: null } },
      { disableIdentityMap: true },
    );
  }

  /** A team run's standing project card (`Run.pendingTeamProjectCard`), on {@link setPendingQuestion}'s terms. */
  async setPendingTeamProjectCard(
    runId: string,
    value: string | null,
    txEm?: EntityManager,
  ): Promise<void> {
    await this.getRepo(txEm).nativeUpdate(
      { id: runId },
      { pendingTeamProjectCard: value },
    );
  }

  /** Every team run standing on a project card — the boot rehydration's read. */
  async listRunsWithPendingTeamProjectCard(
    txEm?: EntityManager,
  ): Promise<Run[]> {
    return this.getRepo(txEm).find(
      { pendingTeamProjectCard: { $ne: null } },
      { disableIdentityMap: true },
    );
  }

  /** A team run's standing member question cards (`Run.pendingMemberQuestions`). */
  async setPendingMemberQuestions(
    runId: string,
    value: string | null,
    txEm?: EntityManager,
  ): Promise<void> {
    await this.getRepo(txEm).nativeUpdate(
      { id: runId },
      { pendingMemberQuestions: value },
    );
  }

  /** Every team run standing on a member's question card — the boot rehydration's read. */
  async listRunsWithPendingMemberQuestions(
    txEm?: EntityManager,
  ): Promise<Run[]> {
    return this.getRepo(txEm).find(
      { pendingMemberQuestions: { $ne: null } },
      { disableIdentityMap: true },
    );
  }

  /**
   * Move the row's `updatedAt` and nothing else — "the user just did something
   * in this thread".
   *
   * The sidebar orders by that column inside its tier, and only a STATUS write
   * moved it: a message that starts a turn does (`running`), and a settle does,
   * but answering a question card does not — the verdict writes an item, and
   * items never touch the run row. So a thread parked on a question led the
   * list while it was asking and dropped to wherever its turn had STARTED the
   * moment it was answered. REPORTED as "как только я на него ответил, он
   * переместился обратно. То есть он прыгает!", and measured on the reporter's
   * own database: `CI336` was last written at 15:44:21, when its turn began,
   * with three threads written since — so answering sent it from first to
   * fourth.
   *
   * An explicit write rather than a no-op update: `onUpdate` fires when the ORM
   * flushes a CHANGED entity, and every write on this DAO is a `nativeUpdate`
   * that bypasses it — which is correct for the readings beside it (a context
   * figure is not activity) and exactly what this one exists to do on purpose.
   */
  async touch(
    runId: string,
    at: Date = new Date(),
    txEm?: EntityManager,
  ): Promise<void> {
    await this.getRepo(txEm).nativeUpdate({ id: runId }, { updatedAt: at });
  }

  /**
   * The run's `runOutcomes` column as it stands in the database — read past
   * the identity map, because the writer (`RunOutcomeBroker`) and the readers
   * that announce the pull-request list hold different copies of the row.
   */
  async runOutcomesOf(
    runId: string,
    txEm?: EntityManager,
  ): Promise<string | null> {
    const row = await this.getRepo(txEm).findOne(
      { id: runId },
      { fields: ['id', 'runOutcomes'], disableIdentityMap: true },
    );
    return row?.runOutcomes ?? null;
  }

  async teamIdOf(runId: string, txEm?: EntityManager): Promise<string | null> {
    const row = await this.getRepo(txEm).findOne(
      { id: runId },
      { fields: ['id', 'teamId'], disableIdentityMap: true },
    );
    return row?.teamId ?? null;
  }

  /**
   * What recording a pull request's outcome reads off its run, in one read
   * past the identity map: the team it ran, the pull-request lists the
   * announce re-projects, and the outcomes column it updates. Null for a
   * run that is gone.
   */
  /** The run's recorded thread outcome column, read alone; null for none or a run that is gone. */
  async threadOutcomeOf(
    runId: string,
    txEm?: EntityManager,
  ): Promise<string | null> {
    const row = await this.getRepo(txEm).findOne(
      { id: runId },
      { fields: ['id', 'threadOutcome'], disableIdentityMap: true },
    );
    return row?.threadOutcome ?? null;
  }

  /** Every run that opened a pull request, with that list alone: the other columns are large. */
  async pullRequestsOfAll(
    txEm?: EntityManager,
  ): Promise<Pick<Run, 'id' | 'pullRequests'>[]> {
    return this.getRepo(txEm).find(
      { pullRequests: { $ne: null } },
      { fields: ['id', 'pullRequests'], disableIdentityMap: true },
    );
  }

  /** What following a pull request needs of these runs, oldest first, without their large columns. */
  async pullRequestReceivers(
    runIds: readonly string[],
    txEm?: EntityManager,
  ): Promise<
    Pick<
      Run,
      | 'id'
      | 'profileId'
      | 'archivedAt'
      | 'createdAt'
      | 'pullRequests'
      | 'pullRequestFix'
      | 'pullRequestFixAt'
      | 'commandCenter'
      | 'editsTeamSlug'
      | 'editsProjectId'
      | 'analysisSourceRunId'
      | 'analysisTeamSlug'
      | 'analysisPurpose'
    >[]
  > {
    return this.getRepo(txEm).find(
      { id: { $in: [...runIds] } },
      {
        fields: [
          'id',
          'profileId',
          'archivedAt',
          'createdAt',
          'pullRequests',
          'pullRequestFix',
          'pullRequestFixAt',
          'commandCenter',
          'editsTeamSlug',
          'editsProjectId',
          'analysisSourceRunId',
          'analysisTeamSlug',
          'analysisPurpose',
        ],
        orderBy: { createdAt: 'asc', id: 'asc' },
        disableIdentityMap: true,
      },
    );
  }

  async userFlagOf(
    runId: string,
    txEm?: EntityManager,
  ): Promise<string | null> {
    const row = await this.getRepo(txEm).findOne(
      { id: runId },
      { fields: ['id', 'userFlag'], disableIdentityMap: true },
    );
    return row?.userFlag ?? null;
  }

  async outcomeContextOf(
    runId: string,
    txEm?: EntityManager,
  ): Promise<Pick<
    Run,
    'teamId' | 'pullRequests' | 'touchedPullRequests' | 'runOutcomes'
  > | null> {
    const row = await this.getRepo(txEm).findOne(
      { id: runId },
      {
        fields: [
          'id',
          'teamId',
          'pullRequests',
          'touchedPullRequests',
          'runOutcomes',
        ],
        disableIdentityMap: true,
      },
    );
    if (row === null) {
      return null;
    }
    return {
      teamId: row.teamId,
      pullRequests: row.pullRequests,
      touchedPullRequests: row.touchedPullRequests,
      runOutcomes: row.runOutcomes,
    };
  }

  /**
   * Make a chat run a team run in place, only while it is still a chat and not
   * archived — a compare-and-set, so two presses never promote twice. True
   * when this write did it. Like {@link updateWithoutActivity}, the managed
   * copy is patched and re-snapshotted.
   */
  async promoteToTeam(
    runId: string,
    data: Partial<Run>,
    em: EntityManager,
  ): Promise<boolean> {
    const changed = await em.nativeUpdate(
      Run,
      { id: runId, teamId: null, archivedAt: null },
      data,
    );
    if (changed === 0) {
      return false;
    }
    this.patchManaged(em, runId, data);
    return true;
  }

  /** Keep who had the last word (`Run.attended`), only when it is not what the run says already. */
  async noteAttended(
    run: Pick<Run, 'id' | 'attended' | 'startedUnattended' | 'scheduleId'>,
    byPerson: boolean,
    em: EntityManager,
  ): Promise<void> {
    const now =
      run.attended ??
      (run.startedUnattended !== true && run.scheduleId === null);
    if (now !== byPerson) {
      await this.updateWithoutActivity(run.id, { attended: byPerson }, em);
    }
  }

  /**
   * Write BOOKKEEPING columns on a run without claiming the run did anything.
   *
   * `updatedAt` is the sidebar's "last activity" — its order and the time each
   * row prints — and `onUpdate` stamps it on every flush of a changed entity.
   * So a write that is about the ROW rather than the conversation moved it too:
   * the pull-request capture pass, which runs over every run the chat list
   * returns, stamped a whole archive at once — REPORTED as every archived
   * thread reading `just now` (and, twelve minutes later, every one reading
   * `12m`), with no way left to tell when any of them was last worked in.
   * Archiving, pinning, filing and renaming are the same kind of write.
   *
   * A `nativeUpdate` bypasses `onUpdate`, as the readings above rely on. What
   * it does not do is tell the identity map, so a managed copy is patched and
   * RE-SNAPSHOTTED here: left stale, the next flush of that fork would see the
   * copy differ from its snapshot, write the columns a second time and stamp
   * `updatedAt` anyway.
   */
  async updateWithoutActivity(
    runId: string,
    data: Partial<Run>,
    txEm?: EntityManager,
  ): Promise<void> {
    const em = txEm ?? this.em;
    await em.nativeUpdate(Run, { id: runId }, data);
    this.patchManaged(em, runId, data);
  }

  /** One statement, never a flush: a row written beside it clears `em` and silently drops an unflushed change. */
  async setStatus(
    runId: string,
    status: RunStatus,
    txEm?: EntityManager,
  ): Promise<void> {
    const em = txEm ?? this.em;
    const data = { status, updatedAt: new Date() };
    const written = await em.nativeUpdate(
      Run,
      { id: runId, status: { $ne: status } },
      data,
    );
    this.patchManaged(em, runId, written > 0 ? data : { status });
  }

  /** Brings `em`'s copy of a row written past it in line, so its next flush writes nothing back. */
  private patchManaged(
    em: EntityManager,
    runId: string,
    data: Partial<Run>,
  ): void {
    const managed = em.getUnitOfWork().getById<Run>(Run, runId);
    if (managed) {
      Object.assign(managed, data);
      em.getUnitOfWork().merge(managed);
    }
  }

  /** Moves how far the user has looked forward to `at`, never back; whether it moved. */
  async advanceSeenAt(
    runId: string,
    at: Date,
    txEm?: EntityManager,
  ): Promise<boolean> {
    if (this.leaving.has(runId)) {
      return false;
    }
    const em = txEm ?? this.em.fork();
    const moved = await em.nativeUpdate(
      Run,
      { id: runId, $or: [{ seenAt: null }, { seenAt: { $lt: at } }] },
      { seenAt: at },
    );
    return moved > 0;
  }

  /**
   * Moves the run's read position forward to `seq`, never back, in one
   * statement, so two devices reporting at once cannot undo each other.
   * Whether it moved.
   */
  async advanceReadSeq(
    runId: string,
    seq: number,
    txEm?: EntityManager,
  ): Promise<boolean> {
    if (this.leaving.has(runId)) {
      return false;
    }
    const em = txEm ?? this.em.fork();
    const moved = await em.nativeUpdate(
      Run,
      {
        id: runId,
        $or: [{ lastReadRootSeq: null }, { lastReadRootSeq: { $lt: seq } }],
      },
      { lastReadRootSeq: seq },
    );
    return moved > 0;
  }

  /**
   * Put `notes` in place of `base` in one statement, so a write begun from
   * notes another device has since replaced changes nothing. Notes that already
   * read `notes` count as written: the answer to that write was lost.
   */
  async replaceNotes(
    runId: string,
    base: string | null,
    notes: string | null,
    txEm?: EntityManager,
  ): Promise<boolean> {
    if (this.leaving.has(runId)) {
      return false;
    }
    const em = txEm ?? this.em.fork();
    const written = await em.nativeUpdate(
      Run,
      { id: runId, $or: [{ notes: base }, { notes }] },
      { notes },
    );
    return written > 0;
  }

  /** Lower the run's standing flag; whether one stood. */
  async clearUserFlag(runId: string, txEm?: EntityManager): Promise<boolean> {
    const em = txEm ?? this.em.fork();
    const cleared = await em.nativeUpdate(
      Run,
      { id: runId, userFlag: { $ne: null } },
      { userFlag: null },
    );
    this.patchManaged(em, runId, { userFlag: null });
    return cleared > 0;
  }

  /**
   * File the last reading taken from this run's agent before its process was
   * closed — see {@link Run.lastMetricsReading}.
   *
   * A bare `nativeUpdate` for `rememberContext`'s reason: nothing here needs
   * the row's other columns, and the caller holds a fork whose entity may
   * predate the session it just said goodbye to.
   */
  async rememberMetricsReading(
    runId: string,
    reading: string | null,
    txEm?: EntityManager,
  ): Promise<void> {
    await this.getRepo(txEm).nativeUpdate(
      { id: runId },
      { lastMetricsReading: reading },
    );
  }

  /**
   * Write (or clear) the summary a geniro compaction owes this run's next turn
   * — see {@link Run.pendingContext}.
   *
   * A bare `nativeUpdate` for `rememberContext`'s reason: nothing here needs the
   * row's other columns, and the caller is holding a fork whose entity may
   * predate the turn that just settled.
   */
  async setPendingContext(
    runId: string,
    context: string | null,
    txEm?: EntityManager,
  ): Promise<void> {
    await this.getRepo(txEm).nativeUpdate(
      { id: runId },
      { pendingContext: context },
    );
  }

  /** The summary this run is owed, left in place until {@link clearPendingContext}. */
  async readPendingContext(
    runId: string,
    txEm?: EntityManager,
  ): Promise<string | null> {
    const run = await this.getRepo(txEm).findOne(
      { id: runId },
      { disableIdentityMap: true, fields: ['pendingContext'] },
    );
    return run?.pendingContext ?? null;
  }

  /** Forget a summary its agent has read; one written since stays owed. */
  async clearPendingContext(
    runId: string,
    context: string,
    txEm?: EntityManager,
  ): Promise<void> {
    await this.getRepo(txEm).nativeUpdate(
      { id: runId, pendingContext: context },
      { pendingContext: null },
    );
  }

  /**
   * Chat runs stuck in a non-terminal `running` state — used by the boot-time
   * reconcile to close runs a crash / SIGKILL / restart left mid-turn.
   */
  async listRunningChats(txEm?: EntityManager): Promise<Run[]> {
    return this.getRepo(txEm).find(
      { teamId: null, status: 'running' },
      { disableIdentityMap: true },
    );
  }

  /**
   * Release every run filed under a group — used when the group is deleted.
   *
   * The runs are UNTOUCHED apart from the column: a folder disappearing must
   * never take a conversation with it, which is the whole reason this exists
   * instead of a cascade. Both run kinds are swept, since the sidebar files
   * chats and team runs into the same groups.
   */
  async clearGroup(groupId: string, txEm?: EntityManager): Promise<number> {
    const runs = await this.getRepo(txEm).find({ groupId });
    for (const run of runs) {
      // The PIN goes with the group, though the chat does not. A pinned
      // position is contiguous within its own scope, so a released run
      // carrying its old number lands in the loose band already holding that
      // slot — two rows claiming one place, in an order the user never made.
      // Clearing is the one outcome that cannot produce a broken band, and it
      // costs an arrangement rather than a conversation.
      //
      // Without touching `updatedAt`: a folder going away is not activity in
      // any of the conversations it held (see `updateWithoutActivity`).
      await this.updateWithoutActivity(
        run.id,
        { groupId: null, pinnedPosition: null },
        txEm,
      );
    }
    return runs.length;
  }

  /**
   * Every PINNED run of one scope — a group, or the loose list when `groupId`
   * is null — in the order the sidebar draws them.
   *
   * The scope is the whole query rather than a filter over every pinned run,
   * because `Run.pinnedPosition` is contiguous WITHIN a scope: two runs in
   * different groups legitimately hold position 0, so a scope-blind read
   * would interleave two bands into one nonsense order.
   *
   * Both run kinds, like {@link clearGroup} and for its reason — the sidebar
   * pins chats and team runs into the same bands. The identity map is
   * deliberately LEFT ON, unlike the read-only listings above: every caller
   * renumbers what it reads and flushes.
   */
  async pinnedInScope(
    groupId: string | null,
    txEm?: EntityManager,
  ): Promise<Run[]> {
    return this.getRepo(txEm).find(
      { groupId, pinnedPosition: { $ne: null } },
      { orderBy: { pinnedPosition: 'asc' } },
    );
  }

  /**
   * Put one run into its scope's pinned band, or take it out, and leave the
   * band contiguous either way.
   *
   * Pinning APPENDS rather than leading the band: the order inside it is the
   * user's own arrangement, and a newly pinned thread shoving itself into
   * first place would move every row they placed there. Pinning a run that is
   * already pinned leaves it exactly where it is, so a replayed request cannot
   * walk a thread to the end of its own band.
   */
  async repin(run: Run, pinned: boolean, txEm?: EntityManager): Promise<void> {
    const next = !pinned
      ? null
      : run.pinnedPosition === null
        ? (await this.pinnedInScope(run.groupId, txEm)).length
        : run.pinnedPosition;
    if (next !== run.pinnedPosition) {
      // A pin is an arrangement of the sidebar, not activity in the thread —
      // see `updateWithoutActivity`.
      await this.updateWithoutActivity(run.id, { pinnedPosition: next }, txEm);
      run.pinnedPosition = next;
    }
    await this.renumberPinned(run.groupId, txEm);
  }

  /**
   * Renumber one scope's pinned band contiguously from 0.
   *
   * Run on every write that touches a band rather than only on the ones that
   * leave a hole, so a band that ever came to share a position — a deleted
   * run, a re-file, a write interrupted half way — is repaired by the next
   * pin. The same self-healing `RunGroupsService.reorder` gives group order.
   */
  async renumberPinned(
    groupId: string | null,
    txEm?: EntityManager,
  ): Promise<void> {
    await this.applyPinnedOrder(await this.pinnedInScope(groupId, txEm), txEm);
  }

  /**
   * Write one band's ARRANGEMENT: the given runs take positions 0..n-1 in the
   * order they arrive.
   *
   * The order is decided by the caller — which runs, and in what sequence, is
   * policy — while the contiguous numbering and the write are this layer's, so
   * no caller has to know that the column may not have gaps in it.
   */
  async applyPinnedOrder(
    ordered: readonly Run[],
    txEm?: EntityManager,
  ): Promise<void> {
    for (const [position, row] of ordered.entries()) {
      if (row.pinnedPosition === position) {
        continue;
      }
      await this.updateWithoutActivity(
        row.id,
        { pinnedPosition: position },
        txEm,
      );
      row.pinnedPosition = position;
    }
  }

  /**
   * Team runs (team executions), newest first, filtered by how much of the
   * archive the caller asked for.
   *
   * The archive predicate is {@link listChats}' own, down to `all` stating no
   * condition at all — the two listings feed ONE sidebar, so a scope that meant
   * different things on either side of it would put a shelved team run in a
   * view the user opened to see only live work.
   */
  async listTeamRuns(
    scope: ChatListScope,
    txEm?: EntityManager,
    page: RunListPage = {},
  ): Promise<Run[]> {
    return this.listPage(
      { teamId: { $ne: null }, ...scopeFilter(scope) },
      page,
      txEm,
    );
  }

  /**
   * The id of every 1:1 chat run, a team's builder chats and archived
   * chats included — what the wall-work boot sweep walks. Ids only: the sweep
   * reads each chat's rows itself.
   */
  async listChatRunIds(txEm?: EntityManager): Promise<string[]> {
    const rows = await this.getRepo(txEm).find(
      { teamId: null },
      { fields: ['id'], disableIdentityMap: true },
    );
    return rows.map((row) => row.id);
  }

  /**
   * Team runs left in a non-terminal state by a crash / SIGKILL — the
   * team executor's boot reconcile closes them (pending counts too: a
   * team run is created `running`, so anything non-terminal is orphaned).
   */
  /** The team runs among `ids` that already ended: neither pending nor running. */
  async listEndedTeamRuns(
    ids: readonly string[],
    txEm?: EntityManager,
  ): Promise<Run[]> {
    if (ids.length === 0) {
      return [];
    }
    return this.getRepo(txEm).find(
      {
        id: { $in: [...ids] },
        teamId: { $ne: null },
        status: { $nin: ['pending', 'running'] },
      },
      { disableIdentityMap: true },
    );
  }

  async listRunningTeamRuns(txEm?: EntityManager): Promise<Run[]> {
    return this.getRepo(txEm).find(
      {
        teamId: { $ne: null },
        status: { $in: ['pending', 'running'] },
      },
      { disableIdentityMap: true },
    );
  }
}

const USAGE_FACT_FIELDS = [
  'id',
  'teamId',
  'agentKind',
  'createdAt',
  'projectId',
  'analysisPurpose',
  'analysisSourceRunId',
  'analysisTeamSlug',
  'editsTeamSlug',
  'editsProjectId',
  'commandCenter',
] as const;

function usageFactsOf(
  run: Pick<Run, (typeof USAGE_FACT_FIELDS)[number]>,
): RunUsageFacts {
  return {
    id: run.id,
    teamId: run.teamId,
    agentKind: run.agentKind,
    createdAt: run.createdAt,
    projectId: run.projectId,
    kind: agentFlagRunKindOf(run),
  };
}

const DIGEST_RUN_FIELDS = [
  'id',
  'title',
  'teamId',
  'projectId',
  'archivedAt',
  'updatedAt',
  'analysisPurpose',
  'analysisSourceRunId',
  'analysisTeamSlug',
  'editsTeamSlug',
  'editsProjectId',
  'commandCenter',
] as const;

/** What {@link RunDao.digestFactsOf} reads of a run. */
export type DigestRunFacts = Pick<Run, (typeof DIGEST_RUN_FIELDS)[number]>;

const QUEUE_RUN_FIELDS = [
  'id',
  'status',
  'archivedAt',
  'agentKind',
  'title',
  'teamId',
  'createdAt',
  'location',
  'remoteState',
] as const;

const PLACED_RUN_FIELDS = [
  'id',
  'status',
  'cwd',
  'title',
  'taskIdentifier',
] as const;

/** What {@link RunDao.placedUnder} reads of a run. */
export type PlacedRunFacts = Pick<Run, (typeof PLACED_RUN_FIELDS)[number]>;

/** What {@link RunDao.queueFactsOf} reads of a run. */
export type QueueRunFacts = Pick<Run, (typeof QUEUE_RUN_FIELDS)[number]>;

/**
 * Not the system analysis, which names neither analysis source, so the two
 * source columns alone would list it. NULL-safe: a run of no purpose passes.
 */
export const NOT_SYSTEM_ANALYSIS = {
  $or: [{ analysisPurpose: null }, { analysisPurpose: { $ne: 'system' } }],
} satisfies FilterQuery<Run>;

/** Not a hidden lessons reflection or its check. NULL-safe, like {@link NOT_SYSTEM_ANALYSIS}. */
export const NOT_LESSONS_REFLECTION = {
  $or: [
    { analysisPurpose: null },
    { analysisPurpose: { $nin: [...LESSONS_PURPOSES] } },
  ],
} satisfies FilterQuery<Run>;

/** A chat of the user's with one agent, alone or with agents it called. */
const CONVERSATION: FilterQuery<Run> = {
  $and: [
    {
      $or: [
        { teamId: null },
        { teamOrigin: { $in: [AGENT_ORIGIN, CHAT_TEAM_ORIGIN] } },
      ],
    },
    { analysisPurpose: null },
  ],
  commandCenter: null,
  editsTeamSlug: null,
  editsProjectId: null,
  analysisSourceRunId: null,
  analysisTeamSlug: null,
};

/** An analysis that is the user's own review, not a lessons reflection. */
const REVIEW_PURPOSE: FilterQuery<Run> = {
  $or: [{ analysisPurpose: null }, { analysisPurpose: 'review' }],
};

function dateOf(stored: number | null): Date | null {
  return stored === null ? null : new Date(stored);
}

/** The archive half of a listing's filter; `all` states no condition. */
function scopeFilter(scope: ChatListScope): {
  archivedAt?: { $ne: null } | null;
} {
  return scope === 'all'
    ? {}
    : { archivedAt: scope === 'archived' ? { $ne: null } : null };
}

function pullRequestsByRun(
  rows: readonly { id: string; pullRequests: string | null }[],
): Map<string, RunPullRequest[]> {
  const byRun = new Map<string, RunPullRequest[]>();
  for (const row of rows) {
    const captured = readRunPullRequests(row.pullRequests);
    if (captured.length > 0) {
      byRun.set(row.id, captured);
    }
  }
  return byRun;
}

function archivedAtOrBefore(cutoff: Date): FilterQuery<Run> {
  return { archivedAt: { $ne: null, $lte: cutoff } };
}
