import { isAbsolute } from 'node:path';

import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable, Logger, Optional } from '@nestjs/common';

import { KnowledgeService } from '../../knowledge/services/knowledge.service';
import { MemoryService } from '../../memory/services/memory.service';
import { ProjectScopeService } from '../../projects/services/project-scope.service';
import type { ItemKind } from '../../runs/runs.types';
import {
  baseTeamSnapshotOf,
  parseTeamSnapshot,
} from '../../teams/utils/team-snapshot';
import {
  type AnalysedThreadKind,
  type AnalysisFiled,
  type AnalysisSink,
  type AnalysisTurn,
  type CardReaders,
  type DigestToolUsage,
  type InstructionFinding,
  type ItemWire,
  KNOWLEDGE_ITEM_KINDS,
  KNOWLEDGE_MOVE_SOURCES,
  MAX_RECOMMENDATIONS_PER_TARGET,
  type MeasuredTeamItem,
  MEMBER_VERDICT_TARGETS,
  RECOMMENDATION_ID_PREFIX,
  RECOMMENDATION_TARGETS,
  type RecommendationItem,
  type RecommendationMarks,
  type RecommendationsPayload,
  type RecommendationsReport,
  RecommendationsReportSchema,
  type RecommendationsTeamStats,
  type RecommendationsTiming,
  type RowOrigin,
  type RunFold,
  SYSTEM_DIGEST_TOOL_USAGE_ROWS,
  SYSTEM_RECOMMENDATION_TARGETS,
  type TeamTextReview,
  type ThreadTimeline,
  type ToolUsageFigures,
} from '../chat.types';
import { AgentFlagDao } from '../dao/agent-flag.dao';
import { ItemDao } from '../dao/item.dao';
import { RunDao } from '../dao/run.dao';
import {
  analysedProjectIdsOf,
  analysedSourceOf,
  overlayProjectIdsOf,
} from '../utils/analysed-runs';
import { laneOf } from '../utils/analysis-lane';
import {
  contentWords,
  coverage,
  loadedRules,
  namesTool,
  RULE_MATCH,
  ruleAbout,
  undoneBy,
} from '../utils/analysis-tool-first';
import { toolUsageIn } from '../utils/digest-tool-usage';
import { payloadFieldText } from '../utils/payload-field-text';
import {
  everySelectedMarked,
  knowledgeWriteOf,
  readCard,
} from '../utils/recommendations-card';
import { patchedCard, readableEntriesOf } from '../utils/recommendations-patch';
import { existingDirectory } from '../utils/resolve-directory';
import { originFields } from '../utils/row-origin';
import {
  issueProblems,
  limitMessage,
  listProblems,
} from '../utils/schema-limits';
import { type CardPullRequest, teamCardStats } from '../utils/team-runs-fold';
import { analysedThreadKindOf } from '../utils/thread-analysis-guide';
import { ThreadReaderService } from './thread-reader.service';
import { ThreadTimelineService } from './thread-timeline.service';

/** Writes one row into the analysis chat's own transcript and answers the row written. */
export type AnalysisRowWriter = (
  kind: ItemKind,
  payload: object,
) => Promise<ItemWire>;

const LESSONS_REFLECTION_REFUSAL =
  'LESSONS_REFLECTION — a lessons reflection files lessons with propose_lessons, never recommendations';

function refused(reason: string): AnalysisFiled {
  return { status: 'refused', reason };
}

const KEPT_FOR_PATCH =
  'The card is kept for this turn: send only `patch` with what fixes these, never the whole card again';

const PATCH_NOT_KEPT =
  'Nothing of this patch was kept — the card stands as it was before it: send one `patch` with every fix, these included';

/** Every problem of a card, at once: each re-send regenerates the card's whole text. */
function refusedFor(
  problems: readonly string[],
  sent: 'whole' | 'patch' = 'whole',
): AnalysisFiled {
  return refused(
    `${listProblems(problems)}. ${sent === 'patch' ? PATCH_NOT_KEPT : KEPT_FOR_PATCH}`,
  );
}

/** A patch's answer with what it named that was not on the card. */
function withNotes(
  filed: AnalysisFiled,
  notes: readonly string[],
): AnalysisFiled {
  if (notes.length === 0) {
    return filed;
  }
  return filed.status === 'recorded'
    ? { ...filed, notes: [...notes] }
    : { ...filed, reason: `${filed.reason} Note: ${notes.join('; ')}.` };
}

/** Whether a path, canonicalized, is the folder of one of these projects. */
export function isProjectFolder(
  folders: ReadonlySet<string>,
): (path: string) => boolean {
  return (path) => {
    const folder = existingDirectory(path);
    return folder !== null && folders.has(folder);
  };
}

/**
 * The checks between an analysis agent and its card: a recommendation must
 * cite rows that exist in the run it names (the source, or one of a team
 * analysis's runs) at or below that run's snapshot, a plain chat
 * gets no team items, ids are unique and say their target — and the
 * timing strip on the card is measured here, never taken from the agent.
 */
@Injectable()
export class AnalysisReportsService {
  private readonly logger = new Logger(AnalysisReportsService.name);

  constructor(
    private readonly em: EntityManager,
    private readonly runDao: RunDao,
    private readonly itemDao: ItemDao,
    private readonly timelines: ThreadTimelineService,
    private readonly memory: MemoryService,
    private readonly threads: ThreadReaderService,
    private readonly projectScope: ProjectScopeService,
    @Optional() private readonly knowledge?: KnowledgeService,
    @Optional() private readonly flags?: AgentFlagDao,
  ) {}

  /**
   * The sink of one turn and the stretch the CLI runs on by itself after it,
   * until the next turn replaces it. It keeps the newest refused card, in memory and only
   * here: the turn that sent it is the one holding its text in its context, a
   * restart ends that turn anyway, and an on-disk copy would be one more place
   * for whatever the card quotes.
   */
  sinkFor(turn: AnalysisTurn, write: AnalysisRowWriter): AnalysisSink {
    let kept: Record<string, unknown> | null = null;
    return {
      turn,
      report: async (call, readers, origin) => {
        if (turn.purpose === 'lessons' || turn.purpose === 'lessons_check') {
          return refused(LESSONS_REFLECTION_REFUSAL);
        }
        if ('patch' in call) {
          if (kept === null) {
            return refused(
              'NO_KEPT_CARD — no refused card is kept: one lasts until a card is recorded or the next turn starts. Send the whole card',
            );
          }
          const held = kept;
          const { card, notes } = patchedCard(held, call.patch);
          const filed = await this.report(
            turn,
            card,
            write,
            readers,
            'patch',
            origin,
          );
          if (filed.status === 'recorded' && kept === held) {
            kept = null;
          }
          return withNotes(filed, notes);
        }
        const card = call.whole;
        kept = card;
        const filed = await this.report(
          turn,
          card,
          write,
          readers,
          'whole',
          origin,
        );
        if (filed.status === 'recorded' && kept === card) {
          kept = null;
        }
        return filed;
      },
      mark: (marks) =>
        turn.purpose === 'lessons' || turn.purpose === 'lessons_check'
          ? Promise.resolve(refused(LESSONS_REFLECTION_REFUSAL))
          : this.mark(turn, marks, write),
    };
  }

  private async report(
    turn: AnalysisTurn,
    card: Record<string, unknown>,
    write: AnalysisRowWriter,
    readers: CardReaders,
    sent: 'whole' | 'patch',
    origin?: RowOrigin,
  ): Promise<AnalysisFiled> {
    const startedAt = Date.now();
    const parsed = RecommendationsReportSchema.strict().safeParse(card, {
      error: limitMessage,
    });
    if (!parsed.success) {
      const problems = issueProblems(parsed.error);
      const readable = readableEntriesOf(card);
      if (readable !== null) {
        const checked = await this.checked(
          turn,
          readable.report,
          readers,
          readable.whole,
          startedAt,
        );
        if ('gone' in checked) {
          return checked.gone;
        }
        problems.push(...checked.problems);
      }
      return refusedFor(problems, sent);
    }
    const report = parsed.data;
    const checked = await this.checked(turn, report, readers, true, startedAt);
    if ('gone' in checked) {
      return checked.gone;
    }
    const {
      problems,
      sourceKind,
      toolUsage,
      teamStats,
      notFolded,
      notRead,
      unseen,
      reading,
      text,
    } = checked;
    if (problems.length > 0) {
      return refusedFor(problems, sent);
    }
    const payload: RecommendationsPayload = {
      ...report,
      items: withToolFigures(withMeasuredEdits(report.items, text), toolUsage),
      ...(report.instructionReview === undefined
        ? {}
        : {
            instructionReview: {
              ...report.instructionReview,
              ...(text === null ? {} : { scope: text.review.scope }),
            },
          }),
      ...(text === null
        ? {}
        : { team: { slug: text.slug, hash: text.review.hash } }),
      sourceRunId: turn.sourceRunId,
      sourceKind,
      timing: reading === null ? null : timingOf(reading.timeline),
      teamStats,
      ...(notFolded > 0 ? { notFolded } : {}),
      ...originFields(origin),
    };
    const row = await write('recommendations', payload);
    return {
      status: 'recorded',
      seq: row.seq,
      count: report.items.length,
      ...(report.members === undefined
        ? {}
        : { members: report.members.length }),
      ...(notFolded === 0 && notRead.length === 0
        ? {}
        : {
            notes: cardNotes({
              folded: teamStats?.runs ?? 0,
              notFolded,
              notRead,
              unseen,
            }),
          }),
    };
  }

  /**
   * Every check past the schema, on a card or on the entries of one that the
   * schema refused which still read: `whole` false leaves out the checks that
   * hold the card's entries against each other, since some are missing.
   */
  private async checked(
    turn: AnalysisTurn,
    report: RecommendationsReport,
    readers: CardReaders,
    whole: boolean,
    startedAt: number,
  ): Promise<
    | { gone: AnalysisFiled }
    | {
        problems: string[];
        sourceKind: AnalysedThreadKind;
        toolUsage: Awaited<
          ReturnType<AnalysisReportsService['frozenToolUsage']>
        >;
        teamStats: RecommendationsTeamStats | null;
        notFolded: number;
        notRead: readonly string[];
        /** Names accepted only because a run the card did not read may have had them. */
        unseen: readonly string[];
        reading: Awaited<ReturnType<ThreadTimelineService['read']>> | null;
        text: ReviewedText | null;
      }
  > {
    const em = this.em.fork();
    let sourceKind: AnalysedThreadKind = turn.system ? 'system' : 'team';
    if (!turn.team && !turn.system) {
      const source = await this.runDao.getById(turn.sourceRunId, em);
      if (source === null) {
        return {
          gone: refused('SOURCE_GONE — the analysed thread has been deleted'),
        };
      }
      sourceKind = analysedThreadKindOf(source);
    }
    const projects = { runDao: this.runDao, projectScope: this.projectScope };
    const problems = checkItems(
      report,
      sourceKind,
      this.memory.enabled,
      report.items.some(
        (item) => item.target === 'project' || item.target === 'overlay',
      )
        ? await analysedProjectIdsOf(turn, projects, em)
        : new Set(),
      report.items.some((item) => item.target === 'overlay')
        ? await overlayProjectIdsOf(turn, projects, em)
        : new Set(),
      this.knowledge?.agentsMayWrite ?? false,
      isProjectFolder(
        report.items.some((item) => item.target === 'external')
          ? await this.projectScope.liveFolders()
          : new Set(),
      ),
    );
    if (whole && turn.team && report.instructionReview === undefined) {
      problems.push(
        "instructionReview is missing: every team analysis reviews the team's own instruction text (view=instructions) and says in instructionReview.checked what it compared and found, or that nothing needs changing",
      );
    }
    const text = await this.reviewedText(turn, report, readers);
    if (text !== null && 'problem' in text) {
      problems.push(text.problem);
    } else {
      problems.push(...(text?.review.problems ?? []));
    }
    problems.push(...(await this.documentProblems(report)));
    problems.push(...(await this.flagProblems(report)));
    const toolUsage = report.items.some((item) => item.tool !== undefined)
      ? await this.frozenToolUsage(turn.analysisRunId, em)
      : null;
    problems.push(...checkToolItems(report, sourceKind, toolUsage));
    if (whole && !turn.team && !turn.system) {
      problems.push(...(await this.loadedRuleProblems(turn, report, em)));
      problems.push(...(await this.toolFailureProblems(turn, report, em)));
    }
    // Each cited row is checked against the run it names, at that run's own
    // snapshot — a team analysis cites several.
    const cited = new Map<string, { snapshotSeq: number; seqs: Set<number> }>();
    const unknownRuns = new Set<string>();
    for (const evidence of [
      ...report.items.flatMap((item) => item.evidence),
      ...(report.members ?? []).flatMap((member) => member.evidence),
    ]) {
      const source = analysedSourceOf(turn, evidence.runId);
      if ('error' in source) {
        unknownRuns.add(evidence.runId ?? '');
        continue;
      }
      const entry = cited.get(source.sourceRunId) ?? {
        snapshotSeq: source.snapshotSeq,
        seqs: new Set<number>(),
      };
      entry.seqs.add(evidence.seq);
      cited.set(source.sourceRunId, entry);
    }
    for (const runId of unknownRuns) {
      problems.push(
        turn.team || turn.system
          ? `evidence runId ${runId} has not been read in this turn: a run is cited against the snapshot its read pinned, so read it first with runId`
          : `evidence runId ${runId} is not the thread this analysis reads: leave runId out`,
      );
    }
    for (const [runId, { snapshotSeq, seqs }] of cited) {
      const wanted = [...seqs];
      const existing = await this.itemDao.existingSeqs(
        runId,
        wanted,
        snapshotSeq,
        em,
      );
      const missing = wanted.filter((seq) => !existing.has(seq));
      if (missing.length > 0) {
        problems.push(
          `evidence seq ${missing.join(', ')} ${missing.length === 1 ? 'does' : 'do'} not exist in the analysed ${turn.team || turn.system ? `run ${runId}` : 'thread'} (snapshot ends at ${snapshotSeq}) — re-read and cite real rows`,
        );
      }
    }
    const {
      stats: teamStats,
      notFolded,
      notRead,
      unread,
    } = await this.cardStats(turn, readers, startedAt);
    if (whole) {
      problems.push(...checkHotspots(report, teamStats, unread));
    }
    // One run's timing would pass for the team's.
    const reading =
      turn.team || turn.system
        ? null
        : await this.timelines.read(
            turn.sourceRunId,
            turn.snapshotSeq,
            turn.sourceWorking,
          );
    const measured = text === null || 'problem' in text ? null : text;
    if (!whole) {
      return {
        problems,
        sourceKind,
        toolUsage,
        teamStats,
        notFolded,
        notRead,
        unseen: [],
        reading,
        text: measured,
      };
    }
    const shown =
      teamStats !== null
        ? new Set(teamStats.agents.map((agent) => agent.node))
        : new Set(
            (reading?.fold.lanes ?? []).map((lane) => laneOf(lane.memberId)),
          );
    problems.push(...checkMembers(report, sourceKind, shown, unread));
    return {
      problems,
      sourceKind,
      toolUsage,
      teamStats,
      notFolded,
      notRead,
      unseen:
        notFolded === 0 ? [] : namesNotShown(report, shown, teamStats !== null),
      reading,
      text: measured,
    };
  }

  /**
   * The card's team items held against the library's copy of the team, read
   * also for a team analysis with none, whose card says how much text was
   * reviewed. Null where there is no team to hold them against.
   */
  private async reviewedText(
    turn: AnalysisTurn,
    report: RecommendationsReport,
    { reviewTeamText }: CardReaders,
  ): Promise<ReviewedText | { problem: string } | null> {
    const items = report.items.filter(
      (item) =>
        item.target === 'team' ||
        item.target === 'overlay' ||
        (movesRuleIn(item) && item.sources !== undefined),
    );
    if (reviewTeamText === null || (!turn.team && items.length === 0)) {
      return null;
    }
    const slug = (await this.threads.analysedTeamOf(turn))?.slug;
    if (slug === undefined) {
      return null;
    }
    const review = await reviewTeamText(slug, items);
    if (review !== null) {
      return { slug, review };
    }
    return items.length === 0
      ? null
      : {
          problem: `${items.map((item) => item.id).join(', ')}: the team '${slug}' is no longer in the library, so a team item cannot be applied — leave it out`,
        };
  }

  /** The usage counters the analysis was started on, as its run froze them; null when it carries none. */
  private async frozenToolUsage(
    analysisRunId: string,
    em: EntityManager,
  ): Promise<DigestToolUsage | null> {
    const run = await this.runDao.getById(analysisRunId, em);
    if (run?.analysisDigest === null || run?.analysisDigest === undefined) {
      return null;
    }
    return toolUsageIn(JSON.parse(run.analysisDigest));
  }

  /**
   * A thread analysis's project items about a rule the thread loaded and its
   * agent named: the rule's text was not the cause, so it gets no added
   * sentence, and is reworded only where an agent row shows a misreading.
   */
  private async loadedRuleProblems(
    turn: AnalysisTurn,
    report: RecommendationsReport,
    em: EntityManager,
  ): Promise<string[]> {
    const items = report.items.filter(
      (item) =>
        item.target === 'project' &&
        (item.kind === 'update' || item.kind === 'add'),
    );
    if (items.length === 0) {
      return [];
    }
    const run = await this.runDao.getById(turn.sourceRunId, em);
    const project =
      run === null ? null : await this.projectScope.projectOfRun(run);
    const rules = loadedRules(run?.projectInstructions ?? null);
    if (project === null || rules.length === 0) {
      return [];
    }
    const said = (
      await this.itemDao.rowsOfKinds(
        turn.sourceRunId,
        ['message', 'reasoning'],
        { before: turn.snapshotSeq + 1 },
        em,
      )
    )
      .filter((row) => row.role !== 'user')
      .map((row) => ({
        seq: row.seq,
        words: contentWords(payloadFieldText(row.payload, 'text')),
      }));
    const problems: string[] = [];
    for (const item of items.filter((entry) => entry.location === project.id)) {
      const rule = ruleAbout(
        rules,
        [item.title, item.change ?? '', item.rootCause].join('\n'),
      );
      const ruleWords = rule === null ? null : contentWords(rule);
      const named =
        ruleWords === null
          ? undefined
          : said.find((row) => coverage(ruleWords, row.words) >= RULE_MATCH);
      if (rule === null || named === undefined) {
        continue;
      }
      const misread =
        item.misreadAt === undefined
          ? undefined
          : said.find((row) => row.seq === item.misreadAt);
      if (item.kind === 'update' && misread !== undefined) {
        continue;
      }
      problems.push(
        `${item.id}: LOADED_RULE_NAMED — the thread loaded the project rule "${rule.slice(0, 160)}" and its agent named it at seq ${named.seq}, so the rule's text is not the cause: leave it word for word and add no sentence to it or beside it. File what would have caught the mistake at that tool or check (X-, R-), or the principle as an item of its own for everyone who can make that mistake (U-) when it holds beyond this rule; otherwise file nothing for it.${
          item.misreadAt !== undefined && misread === undefined
            ? ` misreadAt ${item.misreadAt} is no row of the thread's agent.`
            : ''
        } Only when an agent row shows it read the rule as meaning something else: kind "update" replacing words, with misreadAt naming that row's seq`,
      );
    }
    return problems;
  }

  /**
   * A thread analysis must file each failed call of geniro's own tools that a
   * refusal left undone at the tool, or say in `toolFailuresLeft` why not —
   * a clear refusal does not make up for the part never done.
   */
  private async toolFailureProblems(
    turn: AnalysisTurn,
    report: RecommendationsReport,
    em: EntityManager,
  ): Promise<string[]> {
    const undone = await this.threads.undoneHostToolFailures({
      runId: turn.sourceRunId,
      snapshotSeq: turn.snapshotSeq,
      working: turn.sourceWorking,
    });
    if (undone.length === 0) {
      return [];
    }
    const left = report.toolFailuresLeft ?? [];
    const filedAt = (tool: string): boolean =>
      report.items.some(
        (item) =>
          (item.target === 'external' || item.target === 'geniro') &&
          namesTool(
            [item.title, item.change ?? '', item.rootCause].join('\n'),
            tool,
          ),
      );
    const live = left.some((entry) => entry.why === 'no_tool_project')
      ? await this.projectScope.liveProjects()
      : [];
    const later = new Map(
      (
        await this.itemDao.rowsAtSeqs(
          turn.sourceRunId,
          left.flatMap((entry) =>
            entry.laterSeq === undefined ? [] : [entry.laterSeq],
          ),
          turn.snapshotSeq,
          em,
        )
      ).map((row) => [row.seq, row.payload]),
    );
    const problems: string[] = [];
    for (const { tool, seq, retry } of undone) {
      if (filedAt(tool)) {
        continue;
      }
      const entry = left.find(
        (candidate) => candidate.seq === seq && candidate.tool === tool,
      );
      const failure = `${tool} failed at seq ${seq} and ${undoneBy(retry)}`;
      if (entry === undefined) {
        problems.push(
          `TOOL_FAILURE_UNADDRESSED — ${failure}, so that part was left undone however clearly the refusal named the way on. File it at the tool: an external item (X-) whose location is the folder of the local project that holds ${tool} (view=project localProjects) and whose text names ${tool}. Otherwise add {tool: "${tool}", seq: ${seq}, why} to toolFailuresLeft: "made_good" with laterSeq naming the later call that carried that part, "nothing_left" when the call was never made again because nothing it asked for still needed doing, or "no_tool_project" when no local project holds ${tool} — then say the fix in your reply`,
        );
        continue;
      }
      if (entry.why === 'made_good') {
        const payload =
          entry.laterSeq === undefined ? undefined : later.get(entry.laterSeq);
        if (
          entry.laterSeq === undefined ||
          entry.laterSeq <= seq ||
          payload === undefined ||
          !isToolCallPayload(payload)
        ) {
          problems.push(
            `toolFailuresLeft ${tool} at seq ${seq}: "made_good" takes laterSeq, the seq of a tool call after ${seq} in the thread that carried the part left undone`,
          );
        }
        continue;
      }
      if (entry.why === 'nothing_left') {
        if (retry !== null) {
          problems.push(
            `toolFailuresLeft ${tool} at seq ${seq}: its retry at seq ${retry.seq} dropped ${retry.dropped.join(', ')}, so something was left — file it at the tool, or name the later call that carried it ("made_good")`,
          );
        }
        continue;
      }
      const holder = live.find((project) =>
        namesTool(`${project.name}\n${project.description ?? ''}`, tool),
      );
      if (holder !== undefined) {
        problems.push(
          `toolFailuresLeft ${tool} at seq ${seq}: the local project ${holder.name} says it holds ${tool} — file an external item (X-) with location ${holder.folder}`,
        );
      }
    }
    return problems;
  }

  /** Each flag an item says it answers must be one agents raised. */
  private async flagProblems(report: RecommendationsReport): Promise<string[]> {
    const named = [
      ...new Set(report.items.flatMap((item) => item.addressesFlags ?? [])),
    ];
    if (named.length === 0) {
      return [];
    }
    const known = new Set(
      ((await this.flags?.byHandles(named)) ?? []).map((flag) => flag.handle),
    );
    const unknown = named.filter((handle) => !known.has(handle));
    return unknown.length === 0
      ? []
      : [
          `addressesFlags names ${unknown.join(', ')}, which no agent raised — cite the handles the reads list`,
        ];
  }

  /** What the store's own write would refuse of a knowledge item, ahead of any Apply. */
  private async documentProblems(
    report: RecommendationsReport,
  ): Promise<string[]> {
    const problems: string[] = [];
    const byId = new Map(report.items.map((item) => [item.id, item]));
    const writable = this.knowledge?.agentsMayWrite ?? false;
    for (const item of report.items) {
      if (knowledgeItemProblems(item, byId, writable).length > 0) {
        continue;
      }
      const write = knowledgeWriteOf(item);
      const refusal =
        write === null || this.knowledge === undefined
          ? null
          : await this.knowledge.checkRecommended(write);
      if (refusal !== null) {
        problems.push(`${item.id}: ${refusal.code} — ${refusal.reason}`);
      }
    }
    return problems;
  }

  private async mark(
    turn: AnalysisTurn,
    marks: RecommendationMarks,
    write: AnalysisRowWriter,
  ): Promise<AnalysisFiled> {
    let card: RecommendationsPayload;
    try {
      card = await readCard(
        this.itemDao,
        turn.analysisRunId,
        marks.cardSeq,
        this.em.fork(),
      );
    } catch {
      return refused(
        `there is no recommendations card at seq ${marks.cardSeq} in this chat`,
      );
    }
    const ids = new Set(card.items.map((item) => item.id));
    const unknown = marks.outcomes
      .map((outcome) => outcome.id)
      .filter((id) => !ids.has(id));
    if (unknown.length > 0) {
      return refused(`the card has no ${unknown.join(', ')}`);
    }
    const row = await write('recommendation_outcome', marks);
    return {
      status: 'recorded',
      seq: row.seq,
      count: marks.outcomes.length,
      allMarked: await everySelectedMarked(
        this.itemDao,
        turn.analysisRunId,
        marks.cardSeq,
        this.em.fork(),
      ).catch(() => false),
    };
  }

  /**
   * The card's measured figures, every read ending at the instant a call that
   * began at `startedAt` allows: the runs' fold, their pull requests, the
   * version index and the whole population run together, so what is left of the
   * call after them is the aggregation and the write.
   */
  private async cardStats(
    turn: AnalysisTurn,
    { versionIndex, population }: Omit<CardReaders, 'reviewTeamText'>,
    startedAt: number,
  ): Promise<CardStats> {
    if (!turn.team) {
      return { stats: null, notFolded: 0, notRead: [], unread: new Set() };
    }
    const { slug, runs } = turn.team;
    const inCardTime = <T>(
      read: ((slug: string) => Promise<T | null>) | null,
    ): Promise<{ value: T | null } | null> | null =>
      read === null
        ? null
        : this.threads.withinCardTime(
            () =>
              read(slug).then(
                (value) => ({ value }),
                () => ({ value: null }),
              ),
            startedAt,
          );
    const rows = await this.threads.cardRows(runs, startedAt);
    const [folds, pullRequests, indexRead, populationRead] = await Promise.all([
      this.threads.cardFolds(runs, rows, startedAt),
      this.threads.cardPullRequests(rows, startedAt).catch((error: unknown) => {
        this.logger.warn(
          `the card's pull requests could not be read: ${error instanceof Error ? error.message : String(error)}`,
        );
        return new Map<string, readonly CardPullRequest[]>();
      }),
      inCardTime(versionIndex),
      inCardTime(population),
    ]);
    const late = folds.filter((fold) => fold.late === true);
    return {
      stats: teamCardStats(
        folds.flatMap(({ analysed, run, folded }) =>
          run === null || folded === null
            ? []
            : [
                {
                  title: run.title,
                  createdAt: run.createdAt,
                  folded,
                  pullRequests: pullRequests.get(analysed.runId),
                },
              ],
        ),
        indexRead?.value ?? null,
        populationRead?.value ?? null,
      ),
      notFolded: late.length,
      notRead: [
        ...(versionIndex !== null && indexRead === null
          ? ["the team's version numbers"]
          : []),
        ...(population !== null && populationRead === null
          ? ['the count of every run the team has']
          : []),
      ],
      unread: membersOfUnread(late),
    };
  }
}

/** The card's figures with what its time left out of them. */
interface CardStats {
  stats: RecommendationsTeamStats | null;
  /** Analysed runs the card's time ran out before. */
  notFolded: number;
  /** The reads beside the fold the card's time ran out before, named for the agent. */
  notRead: readonly string[];
  /**
   * The members of the team copy of each of those runs: where one the read runs
   * do not show may have worked unseen. Null when a copy cannot be read, so
   * nothing can be said of any member.
   */
  unread: ReadonlySet<string> | null;
}

function membersOfUnread(late: readonly RunFold[]): ReadonlySet<string> | null {
  const members = new Set<string>();
  for (const { run } of late) {
    const copy = parseTeamSnapshot(
      run === null ? null : baseTeamSnapshotOf(run),
    );
    if (copy.state !== 'readable') {
      return null;
    }
    for (const { id } of copy.team.members) {
      members.add(id);
    }
  }
  return members;
}

/** A name no read run shows may still be a member of a run that was not read. */
function mayHaveWorkedUnseen(
  unread: ReadonlySet<string> | null,
  name: string,
): boolean {
  return unread === null || unread.has(name);
}

/** The members the card rates and the hotspots it names that the runs it read do not show. */
function namesNotShown(
  report: RecommendationsReport,
  shown: ReadonlySet<string>,
  hotspotsChecked: boolean,
): string[] {
  const named = new Set([
    ...(report.members ?? []).map((assessed) => assessed.member),
    ...(hotspotsChecked
      ? report.hotspots.flatMap((hotspot) =>
          hotspot.node === undefined ? [] : [hotspot.node],
        )
      : []),
  ]);
  return [...named].filter((name) => !shown.has(name));
}

/** What a recorded card tells the agent beside it about the reads its time left out. */
function cardNotes({
  folded,
  notFolded,
  notRead,
  unseen,
}: {
  folded: number;
  notFolded: number;
  notRead: readonly string[];
  unseen: readonly string[];
}): string[] {
  return [
    ...(notFolded === 0
      ? []
      : [
          `${
            folded > 0
              ? `${notFolded} of ${folded + notFolded} analysed runs ${notFolded === 1 ? 'was' : 'were'} not read in time, so the card's figures cover only the rest`
              : notFolded === 1
                ? 'The analysed run was not read in time, so the card has no figures'
                : `None of the ${notFolded} analysed runs were read in time, so the card has no figures`
          }${
            unseen.length === 0
              ? ''
              : `, and ${unseen.join(', ')} ${unseen.length === 1 ? 'was' : 'were'} accepted without being checked against the unread run${notFolded === 1 ? '' : 's'}, which the runs it read do not show`
          }`,
        ]),
    ...(notRead.length === 0
      ? []
      : [`Not read in time, so left off the card: ${notRead.join(' and ')}`]),
  ];
}

interface ReviewedText {
  slug: string;
  review: TeamTextReview;
}

/** What an item changes in words — the ledger, the history and a card without drawn edits read it. */
function changeTextOf(
  item: RecommendationItem,
  measured: MeasuredTeamItem | undefined,
): string {
  const worded = (changes: MeasuredTeamItem['changes']): string =>
    (changes ?? [])
      .map(({ path, before, after }) =>
        [
          `${path}:`,
          ...(before === null ? [] : [`- ${before}`]),
          ...(after === null ? [] : [`+ ${after}`]),
        ].join('\n'),
      )
      .join('\n\n');
  if (item.options !== undefined) {
    return item.options
      .map(
        (option) =>
          `Option ${option.id} — ${option.label}\n${worded(measured?.options?.get(option.id)?.changes)}`,
      )
      .join('\n\n');
  }
  return item.change !== undefined && item.edits === undefined
    ? item.change
    : worded(measured?.changes) || item.title;
}

/** Each item with its change in words and, for a team item, what the daemon measured of its edits. */
function withMeasuredEdits(
  items: RecommendationsReport['items'],
  text: ReviewedText | null,
): RecommendationsPayload['items'] {
  return items.map((item) => {
    const measured = text?.review.measured.get(item.id);
    return {
      ...item,
      change: changeTextOf(item, measured),
      ...(measured?.changes === undefined ? {} : { changes: measured.changes }),
      ...(measured?.textChange === undefined
        ? {}
        : { textChange: measured.textChange }),
      ...(item.options === undefined
        ? {}
        : {
            options: item.options.map((option) => ({
              ...option,
              ...measured?.options?.get(option.id),
            })),
          }),
    };
  });
}

function timingOf(timeline: ThreadTimeline): RecommendationsTiming {
  return {
    wallMs: timeline.wallMs,
    activeMs: timeline.activeMs,
    waitingMs: timeline.waitingOnUserMs,
    criticalPathMs: timeline.criticalPathMs,
    sinks: timeline.sinks.map((sink) => ({
      label: sink.memberId ?? 'agent',
      ms: sink.ms,
    })),
  };
}

/**
 * Why a report's member assessments cannot go on a card: a team thread assesses
 * its members and a plain chat none, each member once and only one that took a
 * turn in the analysed runs, and a verdict other than keep is carried out by
 * team, overlay or project items on the same card and rests on at least one
 * mark, while keep carries none.
 */
export function checkMembers(
  report: RecommendationsReport,
  sourceKind: AnalysedThreadKind,
  /** The members that took a turn in the analysed runs, as the reads name them. */
  members: ReadonlySet<string>,
  /** The members of the runs the card had no time to read, none when it read them all. */
  unread: ReadonlySet<string> | null = new Set(),
): string[] {
  const assessed = report.members ?? [];
  if (sourceKind === 'system') {
    return assessed.length === 0
      ? []
      : [
          'a system analysis judges geniro, not a team, so it has no members to assess — leave members out',
        ];
  }
  if (sourceKind === 'chat') {
    return assessed.length === 0
      ? []
      : [
          'the analysed thread is a plain chat, so it has no members to assess — leave members out',
        ];
  }
  if (assessed.length === 0 && members.size > 0) {
    return [
      'assess the members: one entry in members for each member of the team that took a turn in the analysed runs',
    ];
  }
  const problems: string[] = [];
  const items = new Map(report.items.map((item) => [item.id, item]));
  const seen = new Set<string>();
  for (const assessment of assessed) {
    const { member, verdict } = assessment;
    if (seen.has(member)) {
      problems.push(
        `member ${member} is assessed twice — one entry per member`,
      );
    }
    seen.add(member);
    if (!members.has(member) && !mayHaveWorkedUnseen(unread, member)) {
      problems.push(
        `member ${member} took no turn in the analysed runs — assess only members the reads name (${[...members].join(', ')})`,
      );
    }
    const unknown = assessment.items.filter((id) => !items.has(id));
    if (unknown.length > 0) {
      problems.push(
        `member ${member} names ${unknown.join(', ')}, which ${unknown.length === 1 ? 'is' : 'are'} not on the card`,
      );
    }
    const elsewhere = assessment.items.filter((id) => {
      const target = items.get(id)?.target;
      return target !== undefined && !MEMBER_VERDICT_TARGETS.includes(target);
    });
    if (elsewhere.length > 0) {
      problems.push(
        `member ${member} names ${elsewhere.join(', ')} — only team, overlay and project items (W-…, O-…, P-…) carry out a member's verdict`,
      );
    }
    if (verdict === 'keep' && assessment.items.length > 0) {
      problems.push(
        `member ${member} is kept, so it names no items — a member with a change to make is tune, reconfigure, replace or remove`,
      );
    }
    if (verdict !== 'keep' && assessment.items.length === 0) {
      problems.push(
        `member ${member}'s verdict ${verdict} names no item — file the team, overlay or project item that carries it out and name it, or keep the member`,
      );
    }
    if (
      verdict !== 'keep' &&
      assessment.usefulness === null &&
      assessment.quality === null
    ) {
      problems.push(
        `member ${member}'s verdict ${verdict} rests on no mark — judge its usefulness or quality, or keep it while the runs give too little to judge`,
      );
    }
  }
  return problems;
}

export function checkHotspots(
  report: RecommendationsReport,
  teamStats: RecommendationsTeamStats | null,
  unread: ReadonlySet<string> | null = new Set(),
): string[] {
  const problems: string[] = [];
  const ids = new Set(report.items.map((item) => item.id));
  const nodes =
    teamStats === null
      ? null
      : new Set(teamStats.agents.map((agent) => agent.node));
  for (const hotspot of report.hotspots) {
    const unknown = hotspot.items.filter((id) => !ids.has(id));
    if (unknown.length > 0) {
      problems.push(
        `hotspot "${hotspot.title}" names ${unknown.join(', ')}, which ${unknown.length === 1 ? 'is' : 'are'} not on the card`,
      );
    }
    if (
      nodes !== null &&
      hotspot.node !== undefined &&
      !nodes.has(hotspot.node) &&
      !mayHaveWorkedUnseen(unread, hotspot.node)
    ) {
      problems.push(
        `hotspot "${hotspot.title}" names member ${hotspot.node}, which took no turn in the analysed runs — name a member view=runs lists, or leave node out`,
      );
    }
  }
  return problems;
}

const FEWEST_SOURCES: Partial<Record<InstructionFinding, number>> = {
  duplicate: 2,
  contradiction: 2,
};

/**
 * Why an item's change, edits or evidence are not the ones its kind takes: a
 * team item carries edits the daemon writes, any other one its change in words,
 * and only a finding in the team's own text may stand on that text alone,
 * claiming no time or money no run shows.
 */
function teamItemProblems(item: RecommendationItem): string[] {
  const { id, finding, options } = item;
  const problems: string[] = [];
  if (item.target !== 'team') {
    if (item.change === undefined) {
      problems.push(`${id}: \`change\` is missing — the exact change`);
    }
    const quotesTeam = movesRuleIn(item);
    for (const field of ['edits', 'options', 'finding', 'sources'] as const) {
      if (item[field] !== undefined && !(field === 'sources' && quotesTeam)) {
        problems.push(`${id}: only a team item (W-…) carries \`${field}\``);
      }
    }
    if (item.evidence.length === 0) {
      if (!quotesTeam || (item.sources?.length ?? 0) === 0) {
        problems.push(
          quotesTeam
            ? `${id}: cite at least one row of the analysed runs, or quote in \`sources\` the rule ${item.movesWith} takes out of the team, word for word with the field it stands in`
            : `${id}: cite at least one row of the analysed runs`,
        );
      } else if (
        item.impact.minutesSaved !== 0 ||
        (item.impact.costSavedUsd ?? 0) !== 0
      ) {
        problems.push(
          `${id}: no run is cited, so it claims no time or money — send minutesSaved 0 and costSavedUsd null; a saving the runs show goes on ${item.movesWith}, with the row that shows it`,
        );
      }
    }
    return problems;
  }
  const contradiction = finding === 'contradiction';
  if (contradiction !== (options !== undefined)) {
    problems.push(
      contradiction
        ? `${id}: a contradiction carries \`options\`, the ways out the user picks from, instead of \`edits\``
        : `${id}: only a contradiction (\`finding\`) carries \`options\` — one decision is one item with \`edits\``,
    );
  }
  if ((options === undefined) === (item.edits === undefined)) {
    problems.push(
      `${id}: a team item carries its exact \`edits\`, or a contradiction its \`options\`, one of the two`,
    );
  }
  if (
    options !== undefined &&
    new Set(options.map((option) => option.id)).size < options.length
  ) {
    problems.push(`${id}: each option has an id of its own (a, b, c, d)`);
  }
  const sources = item.sources?.length ?? 0;
  const fewest = finding === undefined ? 0 : (FEWEST_SOURCES[finding] ?? 1);
  if (sources < fewest) {
    problems.push(
      `${id}: a ${finding} names ${fewest === 1 ? 'the place it is' : 'every place it is'} read in \`sources\`, at least ${fewest}`,
    );
  }
  if (item.evidence.length === 0) {
    if (finding === undefined) {
      problems.push(
        `${id}: cite at least one row of the analysed runs, or name the \`finding\` and \`sources\` the team's text alone shows`,
      );
    } else if (
      item.impact.minutesSaved !== 0 ||
      (item.impact.costSavedUsd ?? 0) !== 0
    ) {
      problems.push(
        `${id}: no run is cited, so it claims no time or money — minutesSaved 0 and costSavedUsd null; the card shows the text it saves`,
      );
    }
  }
  return problems;
}

/** A project or overlay item that adds a rule its `movesWith` W- item takes out of the team. */
function movesRuleIn(item: RecommendationItem): boolean {
  return (
    item.movesWith !== undefined &&
    (item.target === 'project' || item.target === 'overlay')
  );
}

/** Why a rule's move out of the team cannot go on a card: both halves, one each. */
function ruleMoveProblems(
  item: RecommendationItem,
  byId: ReadonlyMap<string, RecommendationItem>,
): string[] {
  const problems: string[] = [];
  if (item.document !== undefined) {
    problems.push(
      `${item.id}: \`document\` goes on a knowledge item (K-…) only — leave it out of an item that adds a rule moved out of the team`,
    );
  }
  const movesWith = item.movesWith!;
  const source = byId.get(movesWith);
  if (source === undefined) {
    problems.push(
      `${item.id}: movesWith names ${movesWith}, which is not on this card — file the W- item that takes the rule out of the team on the same card, or leave movesWith out and cite a row of the runs`,
    );
    return problems;
  }
  if (source.target !== 'team') {
    problems.push(
      `${item.id}: movesWith on a project or overlay item names the W- item that takes the rule out of the team, and ${movesWith} is not a team item — name that W- item, or leave movesWith out`,
    );
  } else if (source.options !== undefined) {
    problems.push(
      `${item.id}: ${movesWith} is a contradiction, which the user settles by picking an option — leave movesWith out here and file the move on a later card, once one rule stands`,
    );
  }
  const also = [...byId.values()].find(
    (other) => other.id !== item.id && other.movesWith === movesWith,
  );
  if (also !== undefined) {
    problems.push(
      `${movesWith} moves with both ${item.id} and ${also.id} — a rule moves to one place: keep one of them, or give each its own W- item`,
    );
  }
  return problems;
}

/** Why a knowledge item, or an item naming a document, cannot go on a card. */
function knowledgeItemProblems(
  item: RecommendationItem,
  byId: ReadonlyMap<string, RecommendationItem>,
  writable: boolean,
): string[] {
  if (item.target !== 'knowledge') {
    if (movesRuleIn(item)) {
      return ruleMoveProblems(item, byId);
    }
    return item.document === undefined && item.movesWith === undefined
      ? []
      : [
          `${item.id}: movesWith goes on a knowledge item (K-…), or on the project or overlay item that adds a rule a W- item takes out of the team, never on that W- item; \`document\` goes on a knowledge item only — leave them out here`,
        ];
  }
  if (!writable) {
    return [
      `${item.id}: knowledge is off or read-only for agents, so knowledge recommendations cannot apply`,
    ];
  }
  const problems: string[] = [];
  const { document, kind, movesWith } = item;
  if (document === undefined) {
    problems.push(`${item.id}: a knowledge item names its \`document\``);
  }
  if (!KNOWLEDGE_ITEM_KINDS.some((entry) => entry === kind)) {
    problems.push(
      `${item.id}: a knowledge item's kind is add, update or retire`,
    );
  }
  if (document !== undefined && kind === 'add') {
    if (document.handle !== undefined || document.rev !== undefined) {
      problems.push(
        `${item.id}: a new document has no handle or rev yet — kind update or retire changes one`,
      );
    }
    if (document.title === undefined || document.whenToRead === undefined) {
      problems.push(`${item.id}: a new document takes a title and whenToRead`);
    }
  } else if (
    document !== undefined &&
    (document.handle === undefined || document.rev === undefined)
  ) {
    problems.push(
      `${item.id}: kind ${kind} names the document's handle and the rev you read`,
    );
  }
  if (movesWith === undefined) {
    return problems;
  }
  const source = byId.get(movesWith);
  if (source === undefined) {
    problems.push(
      `${item.id}: movesWith names ${movesWith}, which is not on this card`,
    );
    return problems;
  }
  if (source.finding !== undefined) {
    problems.push(
      `${item.id}: ${movesWith} tidies the team's own text, which stays in the team — a team must work without the user's Knowledge, so never move it there to make it shorter`,
    );
  }
  if (!KNOWLEDGE_MOVE_SOURCES.includes(source.target)) {
    problems.push(
      `${item.id}: text moves with a team, repo, user, project or overlay item, not ${movesWith}`,
    );
  }
  const also = [...byId.values()].find(
    (other) => other.id !== item.id && other.movesWith === movesWith,
  );
  if (also !== undefined) {
    problems.push(
      `${movesWith} moves with both ${item.id} and ${also.id} — one document per item`,
    );
  }
  return problems;
}

function figuresOf(
  usage: DigestToolUsage | null,
  tool: NonNullable<RecommendationItem['tool']>,
): ToolUsageFigures | undefined {
  return [...(usage?.rows ?? []), ...(usage?.neverCalled ?? [])].find(
    (row) =>
      row.kind === tool.subjectKind &&
      row.name === tool.subject &&
      row.source === tool.source,
  );
}

/**
 * Why a report's tool subjects cannot go on a card: a subject only on a G-
 * item of a system analysis, named as its frozen digest lists it, and Remove
 * only where the daemon found it eligible.
 */
export function checkToolItems(
  report: RecommendationsReport,
  sourceKind: AnalysedThreadKind,
  usage: DigestToolUsage | null,
): string[] {
  const problems: string[] = [];
  for (const item of report.items) {
    const tool = item.tool;
    if (tool === undefined) {
      continue;
    }
    if (item.target !== 'geniro' || sourceKind !== 'system') {
      problems.push(
        `TOOL_SUBJECT_NOT_FOR_TARGET — ${item.id}: a tool subject goes only on a G- item of a system analysis`,
      );
      continue;
    }
    const figures = figuresOf(usage, tool);
    if (figures === undefined) {
      problems.push(
        `UNKNOWN_TOOL_SUBJECT — ${item.id}: ${tool.subjectKind} ${tool.subject}${tool.source === '' ? '' : ` (${tool.source})`} is not in view=digest toolUsage (section="toolUsage" lists the rows past the first ${SYSTEM_DIGEST_TOOL_USAGE_ROWS}) — name a subject, its kind and source exactly as it lists them`,
      );
      continue;
    }
    if (tool.verdict === 'remove' && !figures.removable) {
      problems.push(
        `REMOVE_BELOW_THRESHOLD — ${item.id}: Remove needs a Geniro tool known 30+ days, offered in 50+ sessions and never called; ${tool.subject} is known since ${figures.knownSince ?? 'never'}, offered in ${figures.offered ?? 0} sessions, called ${figures.calls} times`,
      );
    }
  }
  return problems;
}

/** Each tool item with the figures the daemon froze, never ones the model typed. */
function withToolFigures(
  items: RecommendationsPayload['items'],
  usage: DigestToolUsage | null,
): RecommendationsPayload['items'] {
  return items.map((item) => {
    const figures =
      item.tool === undefined || usage === null
        ? undefined
        : figuresOf(usage, item.tool);
    return item.tool === undefined || figures === undefined || usage === null
      ? item
      : {
          ...item,
          tool: { ...item.tool, figures: { ...figures, asOf: usage.asOf } },
        };
  });
}

/** Why a report's items cannot go on a card as they are. */
export function checkItems(
  report: RecommendationsReport,
  sourceKind: AnalysedThreadKind,
  memoryEnabled: boolean,
  /** The projects the analysed runs belong to — a project item must name one. */
  projectIds: ReadonlySet<string>,
  /** Of those, the ones defaulting to the analysed team — an overlay item must name one. */
  overlayProjectIds: ReadonlySet<string> = projectIds,
  knowledgeWritable = false,
  /** Whether a folder an external item names is a local project's, where a card can be filed. */
  projectFolderAt: (path: string) => boolean = () => true,
): string[] {
  const problems: string[] = [];
  const seen = new Set<string>();
  const byId = new Map(report.items.map((item) => [item.id, item]));
  for (const item of report.items) {
    if (seen.has(item.id)) {
      problems.push(`duplicate id ${item.id}`);
    }
    seen.add(item.id);
    const prefix = RECOMMENDATION_ID_PREFIX[item.target];
    if (!item.id.startsWith(prefix)) {
      problems.push(
        `${item.id} is a ${item.target} item — its id starts with ${prefix}`,
      );
    }
    if (item.target === 'memory' && !memoryEnabled) {
      problems.push(
        `${item.id}: the shared memory is off, so memory recommendations cannot apply`,
      );
    }
    problems.push(...teamItemProblems(item));
    problems.push(...knowledgeItemProblems(item, byId, knowledgeWritable));
    if (
      sourceKind === 'system' &&
      !SYSTEM_RECOMMENDATION_TARGETS.includes(item.target)
    ) {
      problems.push(
        `TARGET_NOT_FOR_SYSTEM — ${item.id}: a system analysis proposes only ${SYSTEM_RECOMMENDATION_TARGETS.join(', ')} items`,
      );
    }
    if (item.target === 'geniro' && sourceKind !== 'system') {
      problems.push(
        `${item.id}: only a system analysis proposes changes to geniro itself`,
      );
    }
    if (item.target === 'team' && sourceKind === 'chat') {
      problems.push(
        `${item.id}: the analysed thread is a plain chat, so only repo, user, memory, project and external recommendations apply`,
      );
    }
    if (item.target === 'overlay') {
      if (sourceKind === 'chat') {
        problems.push(
          `${item.id}: the analysed thread is a plain chat, so it has no team overlay to change`,
        );
      } else if (projectIds.size === 0) {
        problems.push(
          `${item.id}: the analysed runs belong to no project, so overlay recommendations cannot apply`,
        );
      } else if (!projectIds.has(item.location)) {
        problems.push(
          `${item.id}: location must be the projectId whose overlay it changes, the project of an analysed run (${[...projectIds].join(', ')}) — view=project names it`,
        );
      } else if (!overlayProjectIds.has(item.location)) {
        problems.push(
          `${item.id}: project ${item.location} defaults to another team, so its runs would not use an overlay of this one — file a team or project item instead`,
        );
      }
    }
    if (item.target === 'project') {
      if (projectIds.size === 0) {
        problems.push(
          `${item.id}: the analysed runs belong to no project, so project-instructions recommendations cannot apply`,
        );
      } else if (!projectIds.has(item.location)) {
        problems.push(
          `${item.id}: location must be the projectId of an analysed run's project (${[...projectIds].join(', ')}) — view=project names it`,
        );
      }
    }
    if (
      item.target === 'external' &&
      (!isAbsolute(item.location) || !projectFolderAt(item.location))
    ) {
      problems.push(
        `${item.id}: location must be the folder of a local project, exactly as list_projects names it, and ${item.location} is not one — find the project that holds that program or tool under \`localProjects\` in view=project and send its \`folder\`; when no project holds it, drop the item and name the fix in your reply and in its hotspot's \`why\``,
      );
    }
  }
  for (const target of RECOMMENDATION_TARGETS) {
    const count = report.items.filter((item) => item.target === target).length;
    if (count > MAX_RECOMMENDATIONS_PER_TARGET) {
      problems.push(
        `${count} ${target} items — at most ${MAX_RECOMMENDATIONS_PER_TARGET} per target`,
      );
    }
  }
  return problems;
}

/** Whether a row's payload is a tool call's: a tool name and its input. */
function isToolCallPayload(payload: string): boolean {
  try {
    const row: unknown = JSON.parse(payload);
    return (
      typeof row === 'object' &&
      row !== null &&
      'name' in row &&
      typeof row.name === 'string' &&
      'input' in row
    );
  } catch {
    return false;
  }
}
