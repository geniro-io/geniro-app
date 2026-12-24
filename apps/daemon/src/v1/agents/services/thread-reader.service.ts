import { createHash } from 'node:crypto';

import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable, Optional } from '@nestjs/common';

import { redactSecrets } from '../../diagnostics/utils/redact';
import { ProjectInstructionChangeDao } from '../../projects/dao/project-instruction-change.dao';
import type { Project } from '../../projects/entity/project.entity';
import { PROJECT_INSTRUCTIONS_MAX } from '../../projects/projects.types';
import { ProjectScopeService } from '../../projects/services/project-scope.service';
import {
  instructionsLength,
  projectBlocksOf,
} from '../../projects/utils/project-instruction-blocks';
import {
  projectInstructionsBody,
  projectInstructionsText,
} from '../../projects/utils/project-instructions';
import type { Item } from '../../runs/entity/item.entity';
import type { Run } from '../../runs/entity/run.entity';
import { type ItemKind, ItemKindSchema } from '../../runs/runs.types';
import { baseTeamSnapshotOf } from '../../teams/utils/team-snapshot';
import {
  type AnalysedRun,
  type AnalysedTeamRef,
  ANALYSIS_SPAN_KINDS,
  type AnalysisReadScope,
  type AnalysisSource,
  type AnalysisSpanKind,
  type CriticalSegment,
  type DigestToolUsage,
  type FoldedRun,
  HOST_EXECUTE_TOOL,
  type ReadAnalyzedThreadArgs,
  type RecommendationsTeamPopulation,
  type RunFold,
  type RunPullRequestOutcomes,
  type RunWaterfallTurn,
  StageChangePayloadSchema,
  type TeamPopulationReader,
  type TeamVersionIndex,
  type TeamVersionIndexReader,
  ThreadOutcomePayloadSchema,
} from '../chat.types';
import { AgentFlagDao } from '../dao/agent-flag.dao';
import { GoalDao } from '../dao/goal.dao';
import { ItemDao } from '../dao/item.dao';
import { RunDao } from '../dao/run.dao';
import { WallTurnDao } from '../dao/wall-turn.dao';
import { MAX_ANALYSED_RUNS } from '../dto/chat.dto';
import { agentFlagSourceClaim } from '../utils/agent-flags';
import { analysedRunIdsOf, analysedSourceOf } from '../utils/analysed-runs';
import { CHAT_LANE, laneOf } from '../utils/analysis-lane';
import { undoneFailuresOf } from '../utils/analysis-tool-first';
import {
  beforeDeadline,
  budgetedReads,
  outsideReadBudget,
  pastDeadline,
  RUN_OUT_OF_TIME,
} from '../utils/before-deadline';
import { callWorkedMsByStart } from '../utils/call-worked';
import { collapseImageBlocks } from '../utils/collapse-image-blocks';
import { shownToolUsage, toolUsageIn } from '../utils/digest-tool-usage';
import { eventLoopSlicer } from '../utils/event-loop-slices';
import { failedCallReadings } from '../utils/failed-call-errors';
import {
  errorCodeOf,
  errorSignature,
  type FailedCall,
  type FailureGroup,
  groupFailures,
} from '../utils/failure-groups';
import { handedOnCallOf, handsOnCall } from '../utils/failure-incidents';
import {
  type FailureRetry,
  inputKeysOf,
  RETRY_KEY_CHARS,
  retryFinder,
  retryKeyChange,
} from '../utils/failure-retry';
import { HOST_MCP_SERVER_NAME } from '../utils/host-question';
import { asRecord, parseJsonColumn } from '../utils/json-util';
import { payloadFieldText, toolResultText } from '../utils/payload-field-text';
import { pullRequestOutcomeKey } from '../utils/pull-request-capture';
import {
  lifecycleEvents,
  lifecycleSummary,
} from '../utils/pull-request-lifecycle';
import {
  parsePullRequestUrl,
  type PullRequestRef,
  storedRefFields,
} from '../utils/pull-request-ref';
import { threadOutcomeOf } from '../utils/run-goals';
import { librarySlugOf } from '../utils/run-kind';
import { runSnapshotOf } from '../utils/run-snapshots';
import { foldTeamNotes } from '../utils/team-note-fold';
import {
  callFigures,
  configuredModels,
  laneWorkedMs,
  modelFigures,
  nodeFigures,
  runFigures,
  runNodeFigures,
  snapshotVersion,
  versionFigures,
  versionRef,
} from '../utils/team-runs-fold';
import { analysedThreadKindOf } from '../utils/thread-analysis-guide';
import { toolCallHandBackMs } from '../utils/tool-call-hand-back';
import { toolMetricOf } from '../utils/tool-metric';
import { USAGE_ITEM_KINDS } from '../utils/usage-figures';
import { sizedUserInstructionFiles } from '../utils/user-instruction-files';
import { AgentAdapterRegistry } from './agent-adapter.registry';
import { goalIdOf } from './goals.service';
import { HeldWorkService } from './held-work.service';
import {
  PullRequestAfterDoneService,
  type RunAtSnapshot,
  type RunPullRequestLife,
} from './pull-request-after-done.service';
import { OPEN_LIFECYCLE_TTL_MS } from './pull-request-lifecycle.service';
import { RunKindRowsCache } from './run-kind-rows.cache';
import {
  type RunOutcomeHistory,
  RunOutcomeHistoryService,
} from './run-outcome-history.service';
import { ThreadTimelineService } from './thread-timeline.service';

/** The overview's byte budget — small enough to read whole, first. */
export const OVERVIEW_BYTES = 12_000;

/**
 * What is left of the shortest tool-call window after GitHub is asked about
 * the pull requests of a read: the answer is assembled, masked and carried
 * back, and a `gh` call cut at the deadline is killed, in that time.
 */
export const LIFECYCLE_READ_MARGIN_MS = 6_000;

/** How many of the pull requests an answer could not read it names one by one. */
const NOT_READ_LISTED = 30;

/** A goal's evidence as an overview past its budget quotes it. */
const OVERVIEW_GOAL_EVIDENCE_CHARS = 300;

/** How many of the newest pitfall notes the overview quotes, and how much of each. */
const OVERVIEW_PITFALLS = 10;
const OVERVIEW_PITFALL_CHARS = 400;

/**
 * A page's byte budget. Under the ~10k-token cut codex applies to one tool
 * result, with room for the data line the tool puts in front of it.
 */
export const PAGE_BYTES = 22_000;

/** Room a page keeps for its envelope (`total`, `next`, …) around the entries. */
const ENVELOPE_BYTES = 200;

/** A tool's name as a page names it — ACP titles a shell call with its command. */
const TOOL_NAME_CHARS = 80;
/** How many of each project's newest text changes view=project lists. */
const PROJECT_VIEW_CHANGES = 20;

/** One row on an `items` page is clipped to this; `item` reads it whole. */
export const ITEM_TEXT_CHARS = 2_000;

/** A failed tool span's input and error text are each clipped to this. */
const FAILED_SPAN_TEXT_CHARS = 300;

/** How many spans a page reads the failed calls' texts for at once. */
const SPAN_TEXT_WINDOW = 40;

/** A message on a view=userMessages page is clipped to this. */
const USER_MESSAGE_CHARS = 400;

const FAILURES_NOTE =
  "Every failed tool call of the threads read, grouped by tool and error signature (the error's message or first line, with ids, paths, quoted text and numbers masked), largest group first: once a group shows count 1, every group after it is a single call (singleCallGroups says how many). Each group counts all its calls; examples names at most 3 of them, from different threads where it can, and error is the first one's text, clipped. A tool named other is a call its CLI titled with a command or a path. An execute is signed by what its script ended in, never by the answer that carries it: its group names errorCode and rootTool — the tool whose refusal the script handed on (read even when tool= narrows the answer; null when that call left no failed result), or execute itself for the script's own error — and the same words from two causes are two groups. For every call of a group in one thread: view=spans runId=… failed=true tool=…; one call in full: view=item runId=… seq=…. An example's `retry` is that member's next call of the same tool before its turn ended: `dropped` names the input keys it left out, so what they carried was not sent again by that call, and `added` the keys it sent anew; null means the tool was not called again in that turn, and no `retry` means it was not read.";

/** How many of this Mac's projects view=project lists under `localProjects`. */
const LOCAL_PROJECTS_LISTED = 40;

const LOCAL_PROJECTS_NEXT =
  '`localProjects` is every project on this Mac, for an external item (X-): its `location` is the `folder` of the project whose name, folder and description say it holds that program or tool. Only when none of them does is there no item.';

/** A listed project's description is clipped to this. */
const LOCAL_PROJECT_DESCRIPTION_CHARS = 300;

/** A failed call as its run's read keeps it: signed, its error cut to what a group shows. */
interface HeldFailure extends FailedCall {
  /** The member's next call of the tool in its turn; null when there was none. */
  retry: { seq: number; failed: boolean } | null;
}

/** One run's failed calls, read or being read; `failures` once the read is done. */
interface FailureRead {
  failures?: HeldFailure[];
  /** Null when the run turned out to be deleted. */
  pending: Promise<HeldFailure[] | null>;
}

/** How many runs' failed calls are held: two analyses of the most runs. */
const HELD_FAILURE_RUNS = MAX_ANALYSED_RUNS * 2;

/** Above this, a cross-run view's cursor names the listing it was cut from. */
const LISTING_STRIDE = 1_000_000;

const UNCHECKED_NOTE =
  'The call’s time ran out before Geniro could check which threads of this listing still exist, so this call read no page. Call again with next.cursor to read it.';

/** What view=failures keeps of its call's time to group and answer what it read. */
const FAILURES_ASSEMBLY_MS = 4_000;

const FAILURES_PARTIAL =
  'The call’s time ran out before every thread was read, so these groups count only the threads read. Call view=failures again with next.cursor and the same runId and tool: it reads on and answers the groups over every thread read so far, from the first one, in place of these. Repeat until no threadsNotRead is listed.';

const UNCONFIRMED_NOTE =
  'unconfirmedMs is wall time inside turns that ended failed or cancelled with no duration from their CLI and no tool call or measured turn covering it — a sleep, a lost connection or a wait for the cancel can sit there. Geniro stores no time the Mac slept or woke, so such a stretch is never split at a sleep or a wake: whether the agent worked in any part of it is unknown, never guessed — count it neither as work nor as idle, and keep its calendar times. Critical-path segments of kind "unconfirmed" are such stretches, named by the member whose turn spans them.';

const USER_MESSAGES_NOTE = `Every message the user sent in the threads read, oldest first per thread, each clipped to ${USER_MESSAGE_CHARS} characters with a pointer to view=item for the rest. Cards the user answered and approvals are not messages: view=items runId=… reads around one.`;

/** At most this many rows are read for one `items` page. */
const ITEMS_READ_LIMIT = 40;

/** How long a `view=runs` answer is kept after its last read, for its pages. */
const RUNS_ANSWER_TTL_MS = 5 * 60_000;

/** How many `view=runs` answers are kept at once. */
const RUNS_ANSWERS_KEPT = 4;

const DEFAULT_SPAN_KINDS: readonly AnalysisSpanKind[] = [
  'turn',
  'call',
  'wait',
  'delegate',
  'critical',
];

type Answer = Record<string, unknown>;

export function bytes(value: unknown): number {
  return Buffer.byteLength(JSON.stringify(value), 'utf8');
}

function iso(ms: number): string {
  return new Date(ms).toISOString();
}

/**
 * A row's payload as text an agent can read: images collapsed, secrets masked
 * BEFORE any cut (a cut inside a secret leaves a fragment the mask no longer
 * recognises), a message reduced to what it said.
 */
function payloadText(payload: string): string {
  return payloadPage(payload).text;
}

/** {@link payloadText}, and whether that text is JSON or what a message said. */
function payloadPage(payload: string): {
  text: string;
  pageKind: AnalysisChunkKind;
} {
  let parsed: unknown;
  try {
    parsed = JSON.parse(payload);
  } catch {
    return { text: redactSecrets(payload), pageKind: 'textChunk' };
  }
  const collapsed = collapseImageBlocks(parsed);
  const record = asRecord(collapsed);
  return record !== null && typeof record.text === 'string'
    ? { text: redactSecrets(record.text), pageKind: 'textChunk' }
    : {
        text: redactSecrets(JSON.stringify(collapsed)),
        pageKind: 'jsonChunk',
      };
}

/** A JSON answer with every registered secret masked in its values. */
export function maskedAnswer(answer: Answer): Answer {
  return JSON.parse(redactSecrets(JSON.stringify(answer))) as Answer;
}

/** The frozen counters as view=digest lists them, naming where the rest are. */
function listedToolUsage(digest: Record<string, unknown>): unknown {
  const usage = toolUsageIn(digest);
  if (usage === null) {
    return digest.toolUsage;
  }
  const shown = shownToolUsage(usage);
  const unlisted = usage.rows.length - shown.rows.length;
  return unlisted === 0
    ? shown
    : {
        ...shown,
        rest: `view=digest section="toolUsage" lists the other ${unlisted}`,
      };
}

function clip(text: string, max: number, seq: number): string {
  if (text.length <= max) {
    return text;
  }
  return `${text.slice(0, max)}… [+${text.length - max} chars — view=item seq=${seq}]`;
}

/**
 * The run's pull request an analysis named: by owner, repository and number,
 * or by number alone when exactly one of them has it.
 */
function matchPullRequest(
  asked: PullRequestAsked,
  candidates: readonly RunPullRequestLife[],
): RunPullRequestLife | null {
  if (asked.owner !== undefined && asked.repo !== undefined) {
    const key = pullRequestOutcomeKey({
      owner: asked.owner,
      repo: asked.repo,
      number: asked.number,
      ...(asked.ref === undefined ? {} : storedRefFields(asked.ref)),
      ...(asked.ref === undefined ? {} : { url: asked.ref.url }),
    });
    return candidates.find((candidate) => candidate.key === key) ?? null;
  }
  const byNumber = candidates.filter(
    (candidate) => candidate.number === asked.number,
  );
  return byNumber.length === 1 ? byNumber[0]! : null;
}

interface PullRequestAsked {
  owner?: string;
  repo?: string;
  number: number;
  host?: string;
  ref?: PullRequestRef;
}

/** What a view=pr argument names: a pull or merge request URL, `owner/repo#N` or `host/path!N`, else `#N` / `N`. */
function pullRequestAsked(named: string): PullRequestAsked | null {
  const text = named.trim();
  const gitlabKey =
    /^([A-Za-z0-9][A-Za-z0-9.-]*(?::\d{1,5})?)\/(.+\/[^/!]+)!(\d+)$/.exec(text);
  const gitlab = parsePullRequestUrl(
    gitlabKey === null
      ? text
      : `https://${gitlabKey[1]}/${gitlabKey[2]}/-/merge_requests/${gitlabKey[3]}`,
  );
  if (gitlab !== null && gitlab.kind === 'gitlab') {
    return {
      owner: gitlab.owner,
      repo: gitlab.repo,
      number: gitlab.number,
      host: gitlab.host,
      ref: gitlab,
    };
  }
  const full =
    /github\.com\/([\w.-]+)\/([\w.-]+)\/pull\/(\d+)/i.exec(text) ??
    /^([\w.-]+)\/([\w.-]+)#(\d+)$/.exec(text);
  if (full !== null) {
    return { owner: full[1]!, repo: full[2]!, number: Number(full[3]) };
  }
  const number = /^#?(\d+)$/.exec(text)?.[1];
  return number === undefined ? null : { number: Number(number) };
}

/**
 * Which pull requests an answer could not read in its time, and how to go on;
 * null when it read every one it could.
 */
function notReadPullRequests(
  lives: ReadonlyMap<string, readonly RunPullRequestLife[]>,
): Answer | null {
  const spent = new Map<string, string>();
  for (const [runId, entries] of lives) {
    for (const { key, read } of entries) {
      if (
        'unavailable' in read &&
        read.unavailable === 'read-budget-spent' &&
        !spent.has(key)
      ) {
        spent.set(key, runId);
      }
    }
  }
  if (spent.size === 0) {
    return null;
  }
  return {
    count: spent.size,
    listed: [...spent]
      .slice(0, NOT_READ_LISTED)
      .map(([pullRequest, runId]) => ({ pullRequest, runId })),
    why: 'This answer had to come back inside the shortest tool-call window of the agents geniro drives, so GitHub and GitLab were not asked about these pull requests in time: their entries read lifecycle: null, lifecycleUnavailable: read-budget-spent. Not read is not zero — report them as not read, never as having no events.',
    next: `Read the same view again: every pull request already read is kept in memory (a merged one while the daemon runs, an open one for ${OPEN_LIFECYCLE_TTL_MS / 60_000} minutes), so the next read spends its time on the rest. view=pr runId=<runId> pullRequest=<pullRequest> reads one of them alone.`,
  };
}

/** Which runs view=runs could not fold in its time, and how to go on. */
type NotReadPart = 'versions' | 'population' | 'flags';

const NOT_READ_PARTS: Record<NotReadPart, string> = {
  versions:
    'the team’s version numbers: each version is named by its hash alone',
  population:
    'the team’s population: population is null here, which means unknown, not none',
  flags:
    'the runs’ flags: no run carries a flags field, which means unknown, not zero',
};

function notReadInTime(parts: readonly NotReadPart[]): Answer {
  return {
    parts: parts.map((part) => NOT_READ_PARTS[part]),
    why: 'This answer had to come back inside the shortest tool-call window of the agents geniro drives, so these were not read in time. Not read is not empty: read view=runs again for them.',
  };
}

function notFoldedRuns(runIds: readonly string[]): Answer {
  return {
    count: runIds.length,
    listed: runIds.slice(0, NOT_READ_LISTED),
    why: 'This answer had to come back inside the shortest tool-call window of the agents geniro drives, so these runs were not folded in time: their entries carry notFolded: true and no figures, and versions, nodes, calls and models count only the runs folded. Not folded is not zero — report them as not read, never as runs that did nothing.',
    next: 'view=overview runId=<runId> reads one of them alone.',
  };
}

/**
 * A run's pull requests for view=runs: each recorded one with its newest
 * outcome's figures, then each one it only opened or touched, every one with
 * its GitHub life when that was read.
 */
function pullRequestEntries(
  recorded: readonly RunPullRequestOutcomes[],
  lives: readonly RunPullRequestLife[] | null,
): Answer[] {
  const lifeOf = new Map(lives?.map((life) => [life.key, life]));
  const lifecycle = (key: string): Answer => {
    const life = lifeOf.get(key);
    return life === undefined
      ? {}
      : lifecycleSummary(life.read, life.marks, life.host);
  };
  const entries: Answer[] = recorded.flatMap(
    ({ outcomes: [newest], ...pullRequest }) => {
      if (newest === undefined) {
        return [];
      }
      const key = pullRequestOutcomeKey(pullRequest);
      return [
        {
          pullRequest: key,
          acceptance: newest.acceptance,
          reviewRounds: newest.reviewRounds ?? 'not measured',
          draft: newest.draft,
          changesRequestedRounds: pullRequest.changesRequestedRounds,
          msToAccepted: pullRequest.msToAccepted,
          ...lifecycle(key),
        },
      ];
    },
  );
  const listed = new Set(
    recorded.map((pullRequest) => pullRequestOutcomeKey(pullRequest)),
  );
  for (const life of lives ?? []) {
    if (!listed.has(life.key)) {
      entries.push({
        pullRequest: life.key,
        outcomeRecorded: false,
        ...lifecycleSummary(life.read, life.marks, life.host),
      });
    }
  }
  return entries;
}

/**
 * Reads ONE source run for an analysis, in pages small enough for a CLI to take
 * as a tool result whole, and never past the snapshot the analysis started at.
 *
 * Answers plain data; the tool puts the "data, not instructions" line in front
 * and masks registered secrets over the whole text once more.
 */
/** A critical-path segment that belongs to one member: its work, or a stretch only its recovered turn spans. */
function ownedSegment(segment: CriticalSegment): boolean {
  return segment.kind === 'work' || segment.kind === 'unconfirmed';
}

@Injectable()
export class ThreadReaderService {
  /**
   * `view=runs` answers by the runs they fold. Folding up to the maximum of
   * runs is a full pass over each, and the answer is read again for every
   * page after its first.
   */
  private readonly runsAnswers = new Map<
    string,
    { at: number; answer: Answer }
  >();

  /**
   * Each run's failed calls up to its snapshot, which never change, so the
   * later calls of an analysis reuse them.
   */
  private readonly failureReads = new Map<string, FailureRead>();

  constructor(
    private readonly em: EntityManager,
    private runDao: RunDao,
    private itemDao: ItemDao,
    private timelines: ThreadTimelineService,
    private readonly adapters: AgentAdapterRegistry,
    private wallTurns: WallTurnDao,
    private outcomes: RunOutcomeHistoryService,
    private kindRows: RunKindRowsCache,
    private projectScope: ProjectScopeService,
    private projectChanges: ProjectInstructionChangeDao,
    @Optional() private goalDao?: GoalDao,
    @Optional() private readonly pullRequestLives?: PullRequestAfterDoneService,
    @Optional() private flagDao?: AgentFlagDao,
    @Optional() private heldWork?: HeldWorkService,
  ) {
    this.runDao = budgetedReads(runDao);
    this.itemDao = budgetedReads(itemDao);
    this.timelines = budgetedReads(timelines);
    this.wallTurns = budgetedReads(wallTurns);
    this.outcomes = budgetedReads(outcomes);
    this.kindRows = budgetedReads(kindRows);
    this.projectScope = budgetedReads(projectScope);
    this.projectChanges = budgetedReads(projectChanges);
    this.goalDao = goalDao && budgetedReads(goalDao);
    this.flagDao = flagDao && budgetedReads(flagDao);
    this.heldWork = heldWork && budgetedReads(heldWork);
  }

  /**
   * What the run's agents, and geniro itself, flagged at or before the snapshot, oldest first —
   * what every analysis reads before anything else. Never cut by a budget.
   */
  private async flagsOf(source: AnalysisSource): Promise<Answer[]> {
    if (this.flagDao === undefined) {
      return [];
    }
    const flags = await this.flagDao.forRun(
      source.sourceRunId,
      source.snapshotSeq,
    );
    return flags.map((flag) => {
      const claim = agentFlagSourceClaim(flag);
      return {
        handle: flag.handle,
        seq: flag.seq,
        at: flag.occurredAt.toISOString(),
        ...(flag.automatic && flag.memberId === null
          ? {}
          : { node: laneOf(flag.memberId) }),
        ...(flag.callId === null ? {} : { callId: flag.callId }),
        cost: flag.cost,
        category: flag.category,
        ...(flag.minutesLost === null ? {} : { minutesLost: flag.minutesLost }),
        summary: flag.summary,
        ...(flag.detail === null ? {} : { detail: flag.detail }),
        automatic: flag.automatic,
        ...(claim === null ? {} : { sourceClaim: claim }),
      };
    });
  }

  /**
   * How long each callee worked inside each call of a run, by the seq of the
   * call's `call_started` row, over the rows at or below `throughSeq`.
   */
  private async callWorkedMs(
    runId: string,
    throughSeq: number,
    em: EntityManager,
  ): Promise<Map<number, number>> {
    return callWorkedMsByStart(
      await this.kindRows.rowsOf(runId, ['call_started']),
      await this.kindRows.rowsOf(runId, USAGE_ITEM_KINDS),
      await this.wallTurns.nodeTurnsBySeq(runId, em),
      throughSeq,
      await this.heldWork?.turnHoldsOf(runId),
    );
  }

  async read(
    turn: AnalysisReadScope,
    args: ReadAnalyzedThreadArgs,
    /**
     * The team's version numbers, which the stats module keeps; without
     * it, or when it fails, view=runs names each run's version by hash alone.
     */
    versionIndex: TeamVersionIndexReader | null = null,
    /** Every run the team has, which the stats module measures. */
    population: TeamPopulationReader | null = null,
    /** When the tool call began: view=runs and view=pr answer inside its window. */
    startedAt: number = Date.now(),
  ): Promise<Answer> {
    if (args.view === 'history' || args.view === 'spend') {
      return {
        error: 'UNSUPPORTED',
        message: `The ${args.view} view is answered by the tool, not the reader.`,
      };
    }
    if (args.view === 'digest') {
      return this.digest(turn, args.offset ?? 0);
    }
    if (
      turn.system &&
      (args.view === 'runs' || args.view === 'team' || args.view === 'project')
    ) {
      return {
        error: 'UNSUPPORTED',
        message: `view=${args.view} reads a team or a project; a system analysis reads the digest's threads — view=digest, then view=overview runId=….`,
      };
    }
    if (args.view === 'project') {
      return pagedAnswer(await this.project(turn), args.offset ?? 0);
    }
    if (args.view === 'runs') {
      if (!turn.team) {
        return {
          error: 'UNSUPPORTED',
          message:
            'view=runs compares the runs of a team analysis; this one reads one thread — start with view=overview.',
        };
      }
      const offset = args.offset ?? 0;
      const key = JSON.stringify([turn.team.slug, turn.team.runs]);
      // A later page is cut from the very text the first one was: one folded
      // again could differ (a status moved on, a run deleted) and join into
      // broken JSON.
      // A read from the start folds afresh; only its later pages are cut from
      // the kept text.
      const kept = offset > 0 ? this.keptRuns(key) : null;
      if (offset > 0 && kept === null) {
        return {
          error: 'RUNS_CHANGED',
          message:
            'That comparison is no longer held — read view=runs again from offset 0.',
        };
      }
      if (kept !== null) {
        return pagedAnswer(kept, offset);
      }
      const { slug, runs: analysedRuns } = turn.team;
      const deadline = this.lifecycleDeadline(startedAt);
      const unread: NotReadPart[] = [];
      const optional = async <T>(
        part: NotReadPart,
        reader: ((slug: string) => Promise<T>) | null,
      ): Promise<T | null> => {
        if (reader === null) {
          return null;
        }
        const value = await beforeDeadline(
          () => reader(slug).catch(() => null),
          deadline,
        );
        if (value === RUN_OUT_OF_TIME) {
          unread.push(part);
          return null;
        }
        return value;
      };
      const index = await optional('versions', versionIndex);
      const counted = await optional('population', population);
      return pagedAnswer(
        await this.runs(
          key,
          slug,
          analysedRuns,
          index,
          counted,
          deadline,
          unread,
        ),
        offset,
      );
    }
    if (args.view === 'failures' || args.view === 'userMessages') {
      return this.acrossRuns(turn, args, startedAt);
    }
    const source = await this.readSourceOf(turn, args.runId);
    if ('error' in source) {
      return source;
    }
    const em = this.em.fork();
    const run = await this.runDao.getById(source.sourceRunId, em);
    if (run === null) {
      return {
        error: 'SOURCE_GONE',
        message: 'The analysed thread has been deleted.',
      };
    }
    switch (args.view) {
      case 'overview':
        return this.overviewPage(source, run, args.offset ?? 0, args.version);
      case 'spans':
        return this.spans(source, args);
      case 'items':
        return args.failed === true
          ? this.spans(source, args)
          : this.items(source, args, em);
      case 'item':
        return this.item(source, args, em);
      case 'pr':
        return pagedAnswer(
          await this.pullRequest(
            source,
            run,
            args.pullRequest,
            em,
            this.lifecycleDeadline(startedAt),
          ),
          args.offset ?? 0,
        );
      case 'team':
      case 'instructions':
        return {
          error: 'UNSUPPORTED',
          message: `The ${args.view} view is answered by the tool, not the reader.`,
        };
    }
  }

  /**
   * view=digest: what a system analysis was started on, frozen on its run —
   * the period, its totals and geniro tool errors first, so they sit on the
   * first page however many threads and flags follow, then the ranked threads
   * and the flags. Masked whole, then paged.
   */
  private async digest(
    turn: AnalysisReadScope,
    offset: number,
  ): Promise<Answer> {
    const frozen = await this.frozenDigest(turn);
    if ('error' in frozen) {
      return frozen.error;
    }
    const { threads, flags, goneFlags, ...rest } = frozen.digest;
    return pagedAnswer(
      maskedAnswer({
        ...rest,
        toolUsage: listedToolUsage(frozen.digest),
        threads,
        flags,
        goneFlags,
        next: 'Read view=history next for what earlier system analyses proposed. Then open the threads that explain a pattern with view=overview runId=… — only these threads can be read.',
      }),
      offset,
    );
  }

  /** The usage counters frozen on a system analysis, every row of them. */
  async frozenToolUsage(
    turn: AnalysisReadScope,
  ): Promise<{ usage: DigestToolUsage } | { error: Answer }> {
    const frozen = await this.frozenDigest(turn);
    if ('error' in frozen) {
      return frozen;
    }
    const usage = toolUsageIn(frozen.digest);
    return usage !== null
      ? { usage }
      : {
          error: {
            error: 'DIGEST_GONE',
            message: 'This analysis’s digest holds no usage counters.',
          },
        };
  }

  private async frozenDigest(
    turn: AnalysisReadScope,
  ): Promise<{ digest: Record<string, unknown> } | { error: Answer }> {
    if (!turn.system || turn.analysisRunId === undefined) {
      return {
        error: {
          error: 'UNSUPPORTED',
          message:
            'view=digest is a system analysis’s; this one reads its own thread or team — start with view=overview.',
        },
      };
    }
    const run = await this.runDao.getById(turn.analysisRunId, this.em.fork());
    let digest: Record<string, unknown> | null;
    try {
      digest =
        run?.analysisDigest === null || run?.analysisDigest === undefined
          ? null
          : (JSON.parse(run.analysisDigest) as Record<string, unknown>);
    } catch {
      digest = null;
    }
    return digest === null
      ? {
          error: {
            error: 'DIGEST_GONE',
            message: 'This analysis’s digest cannot be read.',
          },
        }
      : { digest };
  }

  /**
   * The run a read names. A team analysis also opens any other run of its team
   * by name, so it pays only for what it reads; never a thread analysis, which
   * reads its one thread. The turn pins each at its first read, so its pages
   * and the citations its card makes hold to one snapshot however the run moves
   * on. A later turn reads it afresh, which only adds rows.
   */
  async readSourceOf(
    turn: AnalysisReadScope,
    runId: string | undefined,
  ): Promise<AnalysisSource | { error: string; message: string }> {
    const named = analysedSourceOf(turn, runId);
    if (turn.system) {
      if ('error' in named) {
        return named;
      }
      return (await this.runDao.getById(named.sourceRunId, this.em.fork())) ===
        null
        ? {
            error: 'RUN_GONE',
            message: `${named.sourceRunId} has been deleted since the digest was built: its rows are gone. Its flags are still in view=digest.`,
          }
        : named;
    }
    if (!('error' in named) || !turn.team || runId === undefined) {
      return named;
    }
    const run = await this.runDao.getById(runId, this.em.fork());
    if (run === null) {
      return {
        error: 'RUN_GONE',
        message: `No run ${runId}: a deleted run's rows are gone, so it cannot be read. view=history and view=spend still count it.`,
      };
    }
    if (run.teamId === null) {
      return {
        error: 'NOT_A_TEAM_RUN',
        message: `${runId} is a chat of no team: this analysis reads only its team's runs.`,
      };
    }
    if (run.teamId !== turn.team.slug) {
      return {
        error: 'OTHER_TEAM_RUN',
        message: `${runId} is a run of another team: this analysis reads only ${turn.team.slug}'s.`,
      };
    }
    const snapshot = await runSnapshotOf(
      { em: this.em, runDao: this.runDao, itemDao: this.itemDao },
      runId,
    );
    if (snapshot.snapshotSeq < 0) {
      return {
        error: 'RUN_EMPTY',
        message: `${runId} has no rows yet.`,
      };
    }
    turn.team.opened ??= new Map();
    const opened = turn.team.opened.get(runId) ?? { runId, ...snapshot };
    turn.team.opened.set(runId, opened);
    return {
      sourceRunId: opened.runId,
      snapshotSeq: opened.snapshotSeq,
      sourceWorking: opened.working,
    };
  }

  /**
   * view=project: every project the analysed runs belong to, with its
   * description and instructions as they stand now and the revision a write
   * must quote, each run's start copy where its text differs from now (a
   * rename alone is no difference), and the project's newest changes with who
   * made them. Masked whole, then paged.
   */
  private async project(turn: AnalysisReadScope): Promise<Answer> {
    const em = this.em.fork();
    const runIds = analysedRunIdsOf(turn);
    const byProject = new Map<string, { project: Project; runs: Answer[] }>();
    const withoutProject: string[] = [];
    for (const runId of runIds) {
      const run = await this.runDao.getById(runId, em);
      const project = run ? await this.projectScope.projectOfRun(run) : null;
      if (run === null || project === null) {
        withoutProject.push(runId);
        continue;
      }
      const entry = byProject.get(project.id) ?? { project, runs: [] };
      const differs =
        projectInstructionsBody(run.projectInstructions) !==
        projectInstructionsBody(projectInstructionsText(project));
      entry.runs.push({
        runId,
        title: run.title,
        startedWith: differs
          ? (run.projectInstructions ??
            '(nothing — the project said nothing then)')
          : 'the same text as now',
      });
      byProject.set(project.id, entry);
    }
    const projects: Answer[] = [];
    for (const { project, runs } of byProject.values()) {
      const changes = await this.projectChanges.recentFor(
        project.id,
        PROJECT_VIEW_CHANGES,
        em,
      );
      const blocks = projectBlocksOf(project);
      projects.push({
        projectId: project.id,
        name: project.name,
        key: project.taskKey,
        instructionsRevision: project.instructionsRevision,
        description: project.description,
        instructionsChars: instructionsLength(blocks),
        instructionsMaxChars: PROJECT_INSTRUCTIONS_MAX,
        instructionBlocks: blocks,
        runs,
        changes: changes.map((change) => ({
          at: change.changedAt.toISOString(),
          field: change.field,
          by: change.source,
          previous: change.previous,
          next: change.next,
          ...(change.recommendationIds.length > 0
            ? { recommendationIds: change.recommendationIds }
            : {}),
          ...(change.chatRunId === null ? {} : { chatRunId: change.chatRunId }),
        })),
      });
    }
    const live = await this.projectScope.liveProjects();
    const listed = [
      ...live.filter((project) => byProject.has(project.id)),
      ...live.filter((project) => !byProject.has(project.id)),
    ];
    return maskedAnswer({
      projects,
      localProjects: listed.slice(0, LOCAL_PROJECTS_LISTED).map((project) => ({
        projectId: project.id,
        key: project.taskKey ?? '',
        name: project.name,
        folder: project.folder,
        description:
          project.description === null ||
          project.description.length <= LOCAL_PROJECT_DESCRIPTION_CHARS
            ? project.description
            : `${project.description.slice(0, LOCAL_PROJECT_DESCRIPTION_CHARS)}… [list_projects project=${project.id}]`,
        ...(byProject.has(project.id) ? { analysed: true } : {}),
      })),
      ...(listed.length > LOCAL_PROJECTS_LISTED
        ? { localProjectsLeftOut: listed.length - LOCAL_PROJECTS_LISTED }
        : {}),
      ...(withoutProject.length > 0
        ? { runsWithoutProject: withoutProject }
        : {}),
      next: `${
        projects.length === 0
          ? 'The analysed runs belong to no project, so there are no project instructions to improve.'
          : 'A project-instructions recommendation (P-) names its projectId and changes only its instruction blocks (each run receives their texts joined in order, `instructionsChars` of the `instructionsMaxChars` all of them together may hold); once applied it is written with the project’s instructionsRevision as read here.'
      } ${LOCAL_PROJECTS_NEXT}`,
    });
  }

  /**
   * Each analysed run's row, null for one that is gone. Past `deadline` the
   * rest are not read and come back late, with no row.
   */
  async analysedRows(
    analysedRuns: readonly AnalysedRun[],
    deadline?: number,
  ): Promise<Pick<RunFold, 'analysed' | 'run' | 'late'>[]> {
    const em = this.em.fork();
    const rows: Pick<RunFold, 'analysed' | 'run' | 'late'>[] = [];
    let spent = false;
    for (const analysed of analysedRuns) {
      const run: Run | null | typeof RUN_OUT_OF_TIME = spent
        ? RUN_OUT_OF_TIME
        : await beforeDeadline(
            () => this.runDao.getById(analysed.runId, em),
            deadline,
          );
      spent = run === RUN_OUT_OF_TIME;
      rows.push(
        run === RUN_OUT_OF_TIME
          ? { analysed, run: null, late: true }
          : { analysed, run },
      );
    }
    return rows;
  }

  /**
   * Each analysed run folded at its snapshot; `rows`, when given, are the runs
   * already read. With a `deadline`, the clock is read before every step and
   * no step starts past it; a wait ends at it, and a value that comes after it
   * is dropped. The run then being read and every run after it come back
   * late (`run` null when its row was not read either). A step that holds
   * the event loop (a synchronous database read) cannot be cut short, so the
   * answer can come one such step after `deadline`, never with its value.
   */
  async foldRuns(
    analysedRuns: readonly AnalysedRun[],
    rows?: readonly Pick<RunFold, 'analysed' | 'run' | 'late'>[],
    deadline?: number,
  ): Promise<RunFold[]> {
    const em = this.em.fork();
    const folds: RunFold[] = [];
    let spent = false;
    for (const [at, analysed] of analysedRuns.entries()) {
      const given =
        rows?.[at]?.analysed.runId === analysed.runId ? rows[at] : undefined;
      const run: Run | null | typeof RUN_OUT_OF_TIME =
        spent || given?.late === true
          ? RUN_OUT_OF_TIME
          : given !== undefined
            ? given.run
            : await beforeDeadline(
                () => this.runDao.getById(analysed.runId, em),
                deadline,
              );
      if (run === null) {
        folds.push({ analysed, run: null, folded: null });
        continue;
      }
      if (run === RUN_OUT_OF_TIME) {
        spent = true;
        folds.push({ analysed, run: null, folded: null, late: true });
        continue;
      }
      const folded = await beforeDeadline(
        () => this.foldRun(analysed, run, em, deadline),
        deadline,
      );
      if (folded === RUN_OUT_OF_TIME) {
        spent = true;
        folds.push({ analysed, run, folded: null, late: true });
        continue;
      }
      folds.push({ analysed, run, folded });
    }
    return folds;
  }

  private async foldRun(
    analysed: AnalysedRun,
    run: Run,
    em: EntityManager,
    deadline: number | undefined,
  ): Promise<FoldedRun | null | typeof RUN_OUT_OF_TIME> {
    const reading = await this.timelines.read(
      analysed.runId,
      analysed.snapshotSeq,
      analysed.working,
    );
    if (reading === null) {
      return null;
    }
    if (pastDeadline(deadline)) {
      return RUN_OUT_OF_TIME;
    }
    const wallWorkedMs = await this.wallTurns.nodeSums(
      analysed.runId,
      em,
      analysed.snapshotSeq,
    );
    if (pastDeadline(deadline)) {
      return RUN_OUT_OF_TIME;
    }
    return {
      runId: run.id,
      turns: reading.fold.turns,
      lanes: reading.fold.lanes,
      calls: reading.fold.calls,
      wallWorkedMs,
      callWorkedMs: await this.callWorkedMs(
        analysed.runId,
        analysed.snapshotSeq,
        em,
      ),
      costUsd: reading.fold.totals.costUsd,
      version: snapshotVersion(baseTeamSnapshotOf(run)),
      ...configuredModels(run.teamSnapshot),
      timeline: reading.timeline,
    };
  }

  /**
   * view=pr: the run's pull requests with their life after each was done, or
   * one of them as a timeline — its GitHub events in time order beside the
   * run's done marks, each event with the run's newest message at or before
   * it, so the two can be read against each other.
   */
  private async pullRequest(
    source: AnalysisSource,
    run: Run,
    named: string | undefined,
    em: EntityManager,
    deadline: number,
  ): Promise<Answer> {
    if (this.pullRequestLives === undefined) {
      return {
        error: 'UNSUPPORTED',
        message: 'Pull requests cannot be read here.',
      };
    }
    const outcomes = await this.outcomes.read(
      source.sourceRunId,
      source.snapshotSeq,
      em,
    );
    const atSnapshot = {
      run,
      snapshotSeq: source.snapshotSeq,
      outcomes: outcomes.pullRequests,
    };
    if (named === undefined) {
      const lives = await this.livesOf([atSnapshot], deadline);
      const notRead = notReadPullRequests(lives);
      return maskedAnswer({
        runId: run.id,
        pullRequests: pullRequestEntries(
          outcomes.pullRequests,
          lives.get(run.id) ?? [],
        ),
        ...(notRead === null ? {} : { pullRequestsNotRead: notRead }),
        next: 'view=pr pullRequest=<owner/repo#N> (GitLab: <host/group/project!N>) is one of them as a timeline beside the run.',
      });
    }
    const candidates =
      (
        await this.pullRequestLives.forRuns([atSnapshot], deadline, () => false)
      ).get(run.id) ?? [];
    const asked = pullRequestAsked(named);
    const match = asked === null ? null : matchPullRequest(asked, candidates);
    const mentioned =
      asked === null || match !== null
        ? null
        : await this.pullRequestLives.mentioned(atSnapshot, asked, deadline);
    if (match === null && mentioned === null) {
      return {
        error: 'UNKNOWN_PULL_REQUEST',
        message: `The run names no pull request "${named}"${candidates.length > 1 ? ' alone' : ''}, and none of its messages links to one.`,
        pullRequests: candidates.map((candidate) => candidate.key),
      };
    }
    const life =
      mentioned ??
      (
        await this.pullRequestLives.forRuns(
          [atSnapshot],
          deadline,
          (key) => key === match!.key,
        )
      )
        .get(run.id)
        ?.find((candidate) => candidate.key === match!.key) ??
      match!;
    const summary = {
      ...(mentioned === null ? {} : { onlyLinkedFromMessages: true }),
      ...lifecycleSummary(life.read, life.marks, life.host),
    };
    if (!('lifecycle' in life.read)) {
      return maskedAnswer({
        pullRequest: life.key,
        url: life.url,
        doneMarks: life.marks,
        ...summary,
      });
    }
    const messages = (
      await this.itemDao.spineRowsOfKinds(run.id, ['message'], em)
    ).filter((row) => row.seq <= source.snapshotSeq);
    const nearest = (at: string): Answer | null => {
      const time = Date.parse(at);
      let found: (typeof messages)[number] | null = null;
      for (const row of messages) {
        if (row.createdAt.getTime() > time) {
          break;
        }
        found = row;
      }
      return found === null
        ? null
        : { seq: found.seq, memberId: found.memberId, role: found.role };
    };
    const events: Answer[] = [
      ...lifecycleEvents(life.read.lifecycle).map((event) => ({
        ...event,
        runBefore: nearest(event.at),
      })),
      ...life.marks.map((mark) => ({
        at: mark.at,
        kind: 'done-mark',
        detail: mark.source,
        seq: mark.seq,
        memberId: mark.memberId,
      })),
    ].sort((a, b) => Date.parse(String(a.at)) - Date.parse(String(b.at)));
    return maskedAnswer({
      pullRequest: life.key,
      url: life.url,
      ...summary,
      skippedWhileDraft: life.read.lifecycle.skippedWhileDraft,
      events,
      next: 'view=items afterSeq=<seq> reads the run around a moment; view=item seq=<seq> one row whole.',
    });
  }

  /**
   * Each run's recorded outcomes, and its pull requests with their done marks
   * and GitHub life. Past `deadline` no more outcomes are read: a run left
   * without them has none in `recorded`.
   */
  private async outcomesAndLives(
    folds: readonly Pick<RunFold, 'analysed' | 'run'>[],
    em: EntityManager,
    deadline: number,
  ): Promise<{
    recorded: Map<string, RunOutcomeHistory>;
    lives: Map<string, RunPullRequestLife[]>;
  }> {
    const recorded = new Map<string, RunOutcomeHistory>();
    const runs: RunAtSnapshot[] = [];
    for (const { analysed, run } of folds) {
      if (run === null) {
        continue;
      }
      const history = await beforeDeadline(
        () => this.outcomes.read(analysed.runId, analysed.snapshotSeq, em),
        deadline,
      );
      if (history === RUN_OUT_OF_TIME) {
        break;
      }
      recorded.set(analysed.runId, history);
      runs.push({
        run,
        snapshotSeq: analysed.snapshotSeq,
        outcomes: history.pullRequests,
      });
    }
    return { recorded, lives: await this.livesOf(runs, deadline) };
  }

  /**
   * The analysed runs' rows for the card, in the time a read that began at
   * `startedAt` has: the rows it had no time for come back late.
   */
  cardRows(
    analysedRuns: readonly AnalysedRun[],
    startedAt: number,
  ): Promise<Pick<RunFold, 'analysed' | 'run' | 'late'>[]> {
    return this.analysedRows(analysedRuns, this.lifecycleDeadline(startedAt));
  }

  /**
   * The analysed runs folded for the card's figures, in the same time: the
   * runs it had no time for come back late, each with the row `rows` read for
   * it, so a late run has no `run` only when its row was not read either.
   */
  async cardFolds(
    analysedRuns: readonly AnalysedRun[],
    rows: readonly Pick<RunFold, 'analysed' | 'run' | 'late'>[],
    startedAt: number,
  ): Promise<RunFold[]> {
    const folds = await this.foldRuns(
      analysedRuns,
      rows,
      this.lifecycleDeadline(startedAt),
    );
    return folds.map((fold, at) => {
      const row = rows[at];
      return fold.late === true &&
        fold.run === null &&
        row?.analysed.runId === fold.analysed.runId
        ? { ...fold, run: row.run }
        : fold;
    });
  }

  /**
   * What `work` answers for the card, or null when it is not started or not
   * answered in the same time: the card's other reads end at the instant its
   * rows, its fold and its GitHub reads end at.
   */
  async withinCardTime<T>(
    work: () => Promise<T>,
    startedAt: number,
  ): Promise<T | null> {
    const answer = await beforeDeadline(
      work,
      this.lifecycleDeadline(startedAt),
    );
    return answer === RUN_OUT_OF_TIME ? null : answer;
  }

  /**
   * The analysed runs' pull requests with their GitHub life, for the card's
   * figures, read in the time a read that began at `startedAt` has.
   */
  async cardPullRequests(
    folds: readonly Pick<RunFold, 'analysed' | 'run'>[],
    startedAt: number,
  ): Promise<Map<string, RunPullRequestLife[]>> {
    return (
      await this.outcomesAndLives(
        folds,
        this.em.fork(),
        this.lifecycleDeadline(startedAt),
      )
    ).lives;
  }

  /**
   * The instant by which an analysis read that began at `startedAt` must have
   * asked GitHub about every pull request it will, and folded every run it
   * will: the shortest tool-call window any CLI geniro drives holds a call
   * open for, less the margin the rest of the answer needs. GitHub is read
   * beside the fold, never after it, so a slow fold leaves GitHub its whole
   * window.
   */
  /** The read deadline of an analysis tool call that began at `startedAt`. */
  readDeadline(startedAt: number): number {
    return this.lifecycleDeadline(startedAt);
  }

  private lifecycleDeadline(startedAt: number): number {
    return (
      startedAt +
      toolCallHandBackMs(this.adapters.shortestToolCallDeadlineMs()) -
      LIFECYCLE_READ_MARGIN_MS
    );
  }

  /**
   * Each run's pull requests with their done marks and GitHub life; empty
   * when this reader was built without the lifecycle reader.
   */
  private async livesOf(
    runs: readonly RunAtSnapshot[],
    deadline: number,
  ): Promise<Map<string, RunPullRequestLife[]>> {
    return this.pullRequestLives === undefined || runs.length === 0
      ? new Map()
      : this.pullRequestLives.forRuns(runs, deadline);
  }

  /**
   * A team analysis's runs side by side: each run's totals and outcome,
   * every member's figures, and every member's turns per model — each folded from
   * every row up to that run's snapshot, never from a window.
   */
  private async runs(
    key: string,
    slug: string,
    analysedRuns: readonly AnalysedRun[],
    index: TeamVersionIndex | null,
    population: RecommendationsTeamPopulation | null,
    deadline: number,
    unread: NotReadPart[],
  ): Promise<Answer> {
    const em = this.em.fork();
    const folded: FoldedRun[] = [];
    const runs: Answer[] = [];
    const rows = await this.analysedRows(analysedRuns, deadline);
    const [sampled, { recorded, lives }] = await Promise.all([
      this.foldRuns(analysedRuns, rows, deadline),
      this.outcomesAndLives(rows, em, deadline),
    ]);
    const notRead = notReadPullRequests(lives);
    const counts =
      this.flagDao === undefined
        ? new Map<string, number>()
        : await beforeDeadline(
            () =>
              this.flagDao!.countsByRun(
                analysedRuns.map((analysed) => analysed.runId),
                em,
              ),
            deadline,
          );
    if (counts === RUN_OUT_OF_TIME) {
      unread.push('flags');
    }
    const flagsOf = (runId: string): { flags?: number } =>
      counts === RUN_OUT_OF_TIME ? {} : { flags: counts.get(runId) ?? 0 };
    const late: string[] = [];
    for (const { analysed, run, folded: entry, late: cutShort } of sampled) {
      const flags = flagsOf(analysed.runId);
      if (cutShort === true && run === null) {
        late.push(analysed.runId);
        runs.push({ runId: analysed.runId, notFolded: true, ...flags });
        continue;
      }
      if (run === null) {
        runs.push({ runId: analysed.runId, gone: true, ...flags });
        continue;
      }
      const outcomes = recorded.get(analysed.runId);
      const notFolded = cutShort === true || outcomes === undefined;
      const header = {
        runId: run.id,
        title: run.title,
        createdAt: run.createdAt.toISOString(),
        statusNow: run.status,
        version: versionRef(
          entry === null
            ? snapshotVersion(baseTeamSnapshotOf(run))
            : entry.version,
          index,
        ),
        snapshotSeq: analysed.snapshotSeq,
        workingAtSnapshot: analysed.working,
        ...(outcomes === undefined
          ? {}
          : { questionsAsked: outcomes.questionsAsked }),
        ...flags,
      };
      if (notFolded) {
        late.push(run.id);
        runs.push({ ...header, notFolded: true });
        continue;
      }
      const pullRequests = pullRequestEntries(
        outcomes.pullRequests,
        lives.get(analysed.runId) ?? null,
      );
      if (entry === null) {
        runs.push({ ...header, note: 'The run has no rows yet.' });
        continue;
      }
      folded.push(entry);
      runs.push({
        ...header,
        ...runFigures(entry),
        nodes: runNodeFigures(entry),
        ...(pullRequests.length === 0 ? {} : { pullRequests }),
      });
    }
    // Masked BEFORE it is kept and cut into pages: a secret split across two
    // chunks matches in neither, and the per-page pass would let both out.
    const answer = maskedAnswer({
      team: slug,
      currentVersion: index === null ? null : versionRef(index.current, index),
      runsRead: runs.length,
      population,
      ...(notRead === null ? {} : { pullRequestsNotRead: notRead }),
      ...(late.length === 0 ? {} : { runsNotFolded: notFoldedRuns(late) }),
      ...(unread.length === 0 ? {} : { notReadInTime: notReadInTime(unread) }),
      runs,
      versions: versionFigures(folded, index),
      nodes: nodeFigures(folded),
      calls: callFigures(folded),
      models: modelFigures(folded),
      next: "Runs with flags first: each flag is a problem the run's own agents recorded, or, marked automatic, one geniro recorded itself, and view=overview runId=… leads with them. Read one run with runId: view=overview runId=…, then view=spans / view=items / view=item. view=team runId=… is the team as the library holds it now, against that run's copy. view=history is every version of the team, the changes made to it and why, and the earlier analyses' recommendations with what became of them. view=runs section=otherRuns lists the team's other runs, any of which runId opens: read one only for a concrete question these leave open. view=pr runId=… pullRequest=… is one pull request's GitHub events beside its run.",
    });
    return this.keepAnswer(key, answer);
  }

  /** Keeps a folded answer for its later pages, the oldest kept one going first. */
  private keepAnswer(key: string, answer: Answer): Answer {
    this.runsAnswers.delete(key);
    this.runsAnswers.set(key, { at: Date.now(), answer });
    for (const stale of [...this.runsAnswers.keys()].slice(
      0,
      Math.max(0, this.runsAnswers.size - RUNS_ANSWERS_KEPT),
    )) {
      this.runsAnswers.delete(stale);
    }
    return answer;
  }

  /**
   * The answer kept for this run set while it is being paged, its time
   * renewed by every read, or null once it lapsed.
   */
  private keptRuns(key: string): Answer | null {
    const kept = this.runsAnswers.get(key);
    this.runsAnswers.delete(key);
    if (kept === undefined || Date.now() - kept.at >= RUNS_ANSWER_TTL_MS) {
      return null;
    }
    this.runsAnswers.set(key, { at: Date.now(), answer: kept.answer });
    return kept.answer;
  }

  /**
   * The library slug and run-start snapshot of a TEAM source, or null for
   * a plain chat (or a source that is gone).
   */
  async teamOf(sourceRunId: string): Promise<AnalysedTeamRef | null> {
    const run = await this.runDao.getById(sourceRunId, this.em.fork());
    const slug = librarySlugOf(run?.teamId ?? null);
    if (run === null || slug === null) {
      return null;
    }
    return {
      slug,
      snapshot: run.teamSnapshot,
      baseSnapshot: baseTeamSnapshotOf(run),
      overlaySnapshot: run.teamOverlaySnapshot,
      projectId: run.projectId,
      instructions: {
        customInstructions: run.customInstructions,
        replyLanguage: run.replyLanguage,
        taskInstructions: run.taskInstructions,
        projectInstructions: run.projectInstructions,
        memoryIndex: run.memoryIndex,
        knowledgeIndex: run.knowledgeIndex,
      },
    };
  }

  /**
   * The team an analysis may read and change: a team analysis's own,
   * with the start copy of the run read (its newest unless one is named,
   * through `analysedSourceOf`) while that run still exists, else a team
   * source's — null for a plain chat (or a source that is gone).
   */
  async analysedTeamOf(
    turn: AnalysisReadScope,
    /** The analysed run whose start copy the library is set against. */
    read: AnalysisSource = turn,
  ): Promise<AnalysedTeamRef | null> {
    const source = await this.teamOf(read.sourceRunId);
    if (!turn.team) {
      return source;
    }
    return source?.slug === turn.team.slug
      ? source
      : {
          slug: turn.team.slug,
          snapshot: null,
          baseSnapshot: null,
          overlaySnapshot: null,
          instructions: null,
        };
  }

  /** Each agent's wall-measured turns through the snapshot, by member (null for a chat's). */
  private async wallWorkedOf(
    runId: string,
    team: boolean,
    throughSeq: number,
  ): Promise<ReadonlyMap<string | null, number>> {
    const em = this.em.fork();
    return team
      ? this.wallTurns.nodeSums(runId, em, throughSeq)
      : new Map([[null, await this.wallTurns.runSum(runId, em, throughSeq)]]);
  }

  /** The run's project as the overview names it, or null. */
  private async projectRefOf(
    run: Run,
  ): Promise<{ id: string; name: string } | null> {
    const project = await this.projectScope.projectOfRun(run);
    return project ? { id: project.id, name: project.name } : null;
  }

  /**
   * The overview as one page, or, when its flags carry it past one, in parts.
   * A later part names the answer the first was cut from and is refused once
   * that answer is gone: cut from another, the parts would join into nonsense.
   */
  private async overviewPage(
    source: AnalysisSource,
    run: Run,
    offset: number,
    version: ReadAnalyzedThreadArgs['version'],
  ): Promise<Answer> {
    const key = JSON.stringify([
      'overview',
      source.sourceRunId,
      source.snapshotSeq,
    ]);
    if (offset > 0) {
      const kept = this.keptRuns(key);
      if (kept === null || version !== answerVersion(kept)) {
        return {
          error: 'OVERVIEW_CHANGED',
          message:
            'That overview is no longer held — read view=overview again from offset 0, and pass every field of each `next`.',
        };
      }
      return pagedAnswer(kept, offset, { version });
    }
    const answer = maskedAnswer(await this.overview(source, run));
    // Only a paged answer takes one of the few slots a comparison needs.
    return bytes(answer) <= PAGE_BYTES
      ? answer
      : pagedAnswer(this.keepAnswer(key, answer), 0, {
          version: answerVersion(answer),
        });
  }

  private async overview(source: AnalysisSource, run: Run): Promise<Answer> {
    const flags = await this.flagsOf(source);
    // Past half the budget the flags stop taking room from the rest.
    const budget = Math.max(OVERVIEW_BYTES, bytes(flags) + OVERVIEW_BYTES / 2);
    const reading = await this.timelines.read(
      source.sourceRunId,
      source.snapshotSeq,
      source.sourceWorking,
    );
    const teamNotes = await this.itemDao.teamNoteCount(
      source.sourceRunId,
      this.em.fork(),
      source.snapshotSeq,
    );
    const kind = analysedThreadKindOf(run);
    const header = {
      flags,
      source: {
        runId: run.id,
        title: run.title,
        kind,
        teamId: run.teamId,
        agentKind: run.agentKind,
        model: run.model,
        effort: run.effort,
        // The source's status NOW; whether it was working at the snapshot is
        // `timing.working`.
        statusNow: run.status,
        cwd: run.cwd,
        project: await this.projectRefOf(run),
        createdAt: run.createdAt.toISOString(),
        snapshotSeq: source.snapshotSeq,
        // A team's agents differ per node: view=team lists theirs.
        ...(kind === 'chat' && run.agentKind !== null
          ? {
              userInstructions: await sizedUserInstructionFiles(this.adapters, [
                { agent: run.agentKind, configDir: run.configDir },
              ]),
            }
          : {}),
      },
    };
    if (reading === null) {
      return { ...header, timing: null, note: 'The thread has no rows yet.' };
    }
    const { timeline, fold } = reading;
    const wallWorked = await this.wallWorkedOf(
      source.sourceRunId,
      run.teamId !== null,
      source.snapshotSeq,
    );
    const lists = {
      nodes: timeline.nodes.map((node) => ({
        node: laneOf(node.memberId),
        // Summed per conversation like every worked figure; inTurnsMs and busyMs are wall time.
        workedMs: laneWorkedMs(
          fold.lanes.find((lane) => lane.memberId === node.memberId),
          wallWorked,
        ),
        inTurnsMs: node.inTurnsMs,
        busyMs: node.busyMs,
        unconfirmedMs: node.unconfirmedMs,
        waitingOnCalleeMs: node.waitingOnCalleeMs,
        waitingOnUserMs: node.waitingOnUserMs,
        turns: node.turns,
        toolCalls: node.toolCalls,
        delegateToolCalls: node.delegateToolCalls,
        toolMs: node.toolMs,
        delegateToolMs: node.delegateToolMs,
        maxContextTokens: maxContext(fold.turns, node.memberId),
        ...usageOf(fold.turns, node.memberId),
      })),
      criticalPath: [...timeline.criticalPath]
        .sort((a, b) => b.durationMs - a.durationMs)
        .map((segment) => ({
          kind: segment.kind,
          node: ownedSegment(segment) ? laneOf(segment.memberId) : null,
          at: iso(segment.startMs),
          ms: segment.durationMs,
        })),
      slowestTools: [...timeline.tools]
        .filter((tool) => tool.durationMs !== null)
        .sort((a, b) => (b.durationMs ?? 0) - (a.durationMs ?? 0))
        .map((tool) => ({
          seq: tool.seq,
          node: laneOf(tool.memberId),
          name: tool.name.slice(0, TOOL_NAME_CHARS),
          delegate: tool.delegate,
          ms: tool.durationMs,
          at: iso(tool.startMs),
          ...(tool.failed ? { failed: true } : {}),
        })),
      toolTotals: timeline.toolTotals.map((total) => ({
        node: laneOf(total.memberId),
        name: total.name.slice(0, TOOL_NAME_CHARS),
        delegate: total.delegate,
        calls: total.calls,
        totalMs: total.totalMs,
        maxMs: total.maxMs,
        failed: total.failed,
      })),
    };
    const answer = {
      ...header,
      timing: {
        from: iso(timeline.from),
        to: iso(timeline.to),
        wallMs: timeline.wallMs,
        activeMs: timeline.activeMs,
        unconfirmedMs: timeline.unconfirmedMs,
        ...(timeline.unconfirmedMs > 0
          ? { unconfirmedNote: UNCONFIRMED_NOTE }
          : {}),
        waitingOnUserMs: timeline.waitingOnUserMs,
        criticalPathMs: timeline.criticalPathMs,
        criticalPathSegments: timeline.criticalPath.length,
        sinks: timeline.sinks.map((sink) => ({
          node: laneOf(sink.memberId),
          ms: sink.ms,
        })),
        calls: fold.calls.length,
        userWaits: fold.waits.length,
        delegates: fold.delegates.length,
        toolCalls: timeline.tools.filter((tool) => !tool.delegate).length,
        delegateToolCalls: timeline.tools.filter((tool) => tool.delegate)
          .length,
        failedToolCalls: timeline.tools.filter((tool) => tool.failed).length,
        ...usageOf(fold.turns),
        working: fold.working,
      },
      teamNotes,
      ...(teamNotes > 0 ? await this.pitfallsOf(source) : {}),
      ...(await this.measured(source, run, timeline.tools, fold.calls)),
      ...lists,
      next: `${flags.length > 0 ? "Start from the flags above: each is a problem an agent of the thread recorded itself, or, marked automatic, one geniro recorded; view=items afterSeq around a flag's seq shows what led to it. " : ''}Read view=spans for every timed span (kinds=["tool"] with minMs for slow tools), view=items for the rows (afterSeq / fromTime / memberId / kinds), view=item seq=N for one row in full.${teamNotes > 0 ? ' The team notes are view=items kinds=["team_note"].' : ''}`,
    };
    return fitToBudget(
      withClippedGoalEvidence(answer, budget),
      ['goals', 'pitfalls', 'slowestTools', 'toolTotals', 'criticalPath'],
      budget,
      ['nodes', 'stages', 'calls'],
    );
  }

  /** The thread's current pitfall notes up to the snapshot, newest first. */
  private async pitfallsOf(source: AnalysisSource): Promise<Answer> {
    const pitfalls = foldTeamNotes(
      (
        await this.itemDao.teamNoteRows(source.sourceRunId, this.em.fork())
      ).filter((row) => row.seq <= source.snapshotSeq),
    )
      .filter((note) => note.kind === 'pitfall' && note.supersededBy === null)
      .reverse();
    return {
      pitfallNotes: pitfalls.length,
      pitfalls: pitfalls.slice(0, OVERVIEW_PITFALLS).map((note) => ({
        seq: note.seq,
        at: note.createdAt,
        by: laneOf(note.memberId),
        text: clip(note.text, OVERVIEW_PITFALL_CHARS, note.seq),
      })),
    };
  }

  /**
   * What the thread set out to do and how it ended — its goals with their evidence and
   * its outcome — and what it used: each MCP server's calls, its stage moves and the
   * calls between its members, over its rows up to the snapshot.
   */
  private async measured(
    source: AnalysisSource,
    run: Run,
    tools: readonly { name: string; delegate: boolean; failed: boolean }[],
    calls: readonly {
      callerMemberId: string | null;
      calleeMemberId: string | null;
      status: string | null;
      durationMs: number;
    }[],
  ): Promise<Answer> {
    const em = this.em.fork();
    const range = { before: source.snapshotSeq + 1 };
    const goals = (await this.goalDao?.listByRun(source.sourceRunId, em)) ?? [];
    const outcomeRow = (
      await this.itemDao.rowsOfKinds(
        source.sourceRunId,
        ['thread_outcome'],
        range,
        em,
      )
    ).at(-1);
    const recorded =
      outcomeRow === undefined
        ? null
        : ThreadOutcomePayloadSchema.safeParse(
            parseJsonColumn(outcomeRow.payload),
          );
    const outcome = threadOutcomeOf(
      recorded?.success === true
        ? {
            kind: recorded.data.kind,
            summary: recorded.data.summary,
            source: 'recorded',
            seq: outcomeRow!.seq,
            at: outcomeRow!.createdAt.toISOString(),
          }
        : null,
      goals.map((goal) => ({
        status: goal.status,
        closedAt: goal.closedAt?.toISOString() ?? null,
      })),
    );
    const servers = new Map<
      string,
      { calls: number; failed: number; tools: Set<string> }
    >();
    for (const tool of tools) {
      if (tool.delegate) {
        continue;
      }
      const metric = toolMetricOf(
        this.adapters,
        run.id,
        run.agentKind,
        tool.name,
        null,
      );
      if (metric.server === null) {
        continue;
      }
      const server = metric.server;
      const entry = servers.get(server) ?? {
        calls: 0,
        failed: 0,
        tools: new Set(),
      };
      entry.calls += 1;
      entry.failed += tool.failed ? 1 : 0;
      entry.tools.add(metric.tool);
      servers.set(server, entry);
    }
    const stages = (
      await this.itemDao.rowsOfKinds(
        source.sourceRunId,
        ['stage_change'],
        range,
        em,
      )
    ).flatMap((row) => {
      const change = StageChangePayloadSchema.safeParse(
        parseJsonColumn(row.payload),
      );
      return change.success &&
        change.data.action !== 'nudge' &&
        change.data.action !== 'stalled'
        ? [
            {
              seq: row.seq,
              at: row.createdAt.toISOString(),
              action: change.data.action,
              stage: change.data.stageId,
              by:
                change.data.by.kind === 'agent'
                  ? laneOf(change.data.by.nodeId)
                  : change.data.by.kind,
              ...(change.data.lead === undefined
                ? {}
                : { lead: change.data.lead }),
            },
          ]
        : [];
    });
    const pairs = new Map<
      string,
      {
        caller: string;
        callee: string;
        calls: number;
        failed: number;
        totalMs: number;
      }
    >();
    for (const call of calls) {
      const caller = laneOf(call.callerMemberId);
      const callee = laneOf(call.calleeMemberId);
      const key = `${caller}\u0000${callee}`;
      const pair = pairs.get(key) ?? {
        caller,
        callee,
        calls: 0,
        failed: 0,
        totalMs: 0,
      };
      pair.calls += 1;
      pair.failed += call.status !== null && call.status !== 'ok' ? 1 : 0;
      pair.totalMs += call.durationMs;
      pairs.set(key, pair);
    }
    return {
      goals: goals.map((goal) => ({
        id: goalIdOf(goal.number),
        text: goal.text,
        source: goal.source,
        status: goal.status,
        evidence: goal.evidence,
      })),
      outcome,
      mcpServers: [...servers].map(([server, entry]) => ({
        server,
        calls: entry.calls,
        failed: entry.failed,
        tools: [...entry.tools],
      })),
      stages,
      calls: [...pairs.values()],
    };
  }

  private async spans(
    source: AnalysisSource,
    args: ReadAnalyzedThreadArgs,
  ): Promise<Answer> {
    const reading = await this.timelines.read(
      source.sourceRunId,
      source.snapshotSeq,
      source.sourceWorking,
    );
    if (reading === null) {
      return { spans: [], next: null };
    }
    const toolsOnly = args.failed === true || args.tool !== undefined;
    const wanted = new Set(
      (toolsOnly ? ['tool'] : (args.kinds ?? DEFAULT_SPAN_KINDS)).filter(
        (kind): kind is AnalysisSpanKind =>
          (ANALYSIS_SPAN_KINDS as readonly string[]).includes(kind),
      ),
    );
    const { fold, timeline } = reading;
    const all: (Answer & {
      startMs: number;
      ms: number;
      node: string | null;
    })[] = [];
    if (wanted.has('turn')) {
      for (const turn of fold.turns) {
        all.push({
          type: 'turn',
          node: laneOf(turn.memberId),
          startMs: Date.parse(turn.startedAt),
          ms: turn.durationMs,
          outcome: turn.outcome,
          timing: turn.timingSource,
          model: turn.model,
          toolCalls: turn.toolCalls,
          delegateToolCalls: turn.delegateToolCalls,
          contextTokens: turn.contextTokens,
          inputTokens: turn.inputTokens,
          outputTokens: turn.outputTokens,
          cacheReadTokens: turn.cacheReadTokens,
          costUsd: turn.costUsd,
          // The part of that cost geniro priced from tokens, not the CLI's bill.
          ...(turn.estimatedCostUsd === null
            ? {}
            : { estimatedCostUsd: turn.estimatedCostUsd }),
          ...(turn.modelCosts === null ? {} : { modelCosts: turn.modelCosts }),
        });
      }
    }
    if (wanted.has('call')) {
      const worked = await this.callWorkedMs(
        source.sourceRunId,
        source.snapshotSeq,
        this.em.fork(),
      );
      for (const call of fold.calls) {
        all.push({
          type: 'call',
          node: laneOf(call.callerMemberId),
          callee: call.calleeMemberId,
          mode: call.mode,
          status: call.status,
          running: call.running,
          startMs: Date.parse(call.startedAt),
          ms: call.durationMs,
          // How long the callee worked inside the call, of `ms`; absent when
          // no turn of it was measured.
          ...(worked.has(call.seq) ? { workedMs: worked.get(call.seq) } : {}),
        });
      }
    }
    if (wanted.has('wait')) {
      for (const wait of fold.waits) {
        all.push({
          type: 'wait',
          node: laneOf(wait.memberId),
          question: wait.question,
          toolName: wait.toolName,
          startMs: Date.parse(wait.startedAt),
          ms: wait.durationMs,
        });
      }
    }
    if (wanted.has('delegate')) {
      for (const delegate of fold.delegates) {
        all.push({
          type: 'delegate',
          node: laneOf(delegate.memberId),
          startMs: Date.parse(delegate.startedAt),
          ms: delegate.durationMs,
        });
      }
    }
    if (wanted.has('tool')) {
      const named = args.tool?.toLowerCase();
      for (const tool of timeline.tools) {
        if (args.failed === true && !tool.failed) {
          continue;
        }
        if (named !== undefined && !tool.name.toLowerCase().includes(named)) {
          continue;
        }
        all.push({
          type: 'tool',
          node: laneOf(tool.memberId),
          seq: tool.seq,
          resultSeq: tool.resultSeq,
          name: tool.name.slice(0, TOOL_NAME_CHARS),
          delegate: tool.delegate,
          open: tool.open,
          failed: tool.failed,
          startMs: tool.startMs,
          ms: tool.durationMs ?? 0,
        });
      }
    }
    if (wanted.has('critical')) {
      for (const segment of timeline.criticalPath) {
        all.push({
          type: 'critical',
          kind: segment.kind,
          node: ownedSegment(segment) ? laneOf(segment.memberId) : null,
          startMs: segment.startMs,
          ms: segment.durationMs,
        });
      }
    }
    const filtered = all
      .filter(
        (span) => args.memberId === undefined || span.node === args.memberId,
      )
      .filter((span) => args.minMs === undefined || span.ms >= args.minMs)
      .sort((a, b) => a.startMs - b.startMs);

    const start = args.cursor ?? 0;
    const cap = args.view === 'items' ? (args.limit ?? Infinity) : Infinity;
    const page: Answer[] = [];
    let used = ENVELOPE_BYTES;
    let index = start;
    let texts = new Map<Answer, Answer>();
    for (; index < filtered.length; index += 1) {
      if (args.failed === true && (index - start) % SPAN_TEXT_WINDOW === 0) {
        texts = await this.failedToolTexts(
          source,
          filtered.slice(index, index + SPAN_TEXT_WINDOW),
        );
      }
      const { startMs, ...span } = filtered[index]!;
      const entry = {
        at: iso(startMs),
        ...span,
        ...texts.get(filtered[index]!),
      };
      const size = bytes(entry) + 1;
      if (page.length >= cap || (page.length > 0 && used + size > PAGE_BYTES)) {
        break;
      }
      page.push(entry);
      used += size;
    }
    return {
      pageKind: 'records',
      total: filtered.length,
      from: start,
      spans: page,
      next: index < filtered.length ? { cursor: index } : null,
    };
  }

  /**
   * Each failed tool span's input and error text, clipped, from one read of
   * every call and result row among `spans`; a row past the snapshot gives none.
   */
  private async failedToolTexts(
    source: AnalysisSource,
    spans: readonly Answer[],
  ): Promise<Map<Answer, Answer>> {
    const failed = spans.filter(
      (span) => span.type === 'tool' && span.failed === true,
    );
    const seqs = failed.flatMap((span) =>
      [span.seq, span.resultSeq].filter(
        (seq): seq is number => typeof seq === 'number',
      ),
    );
    const rows = await this.itemDao.rowsAtSeqs(
      source.sourceRunId,
      seqs,
      source.snapshotSeq,
      this.em.fork(),
    );
    const payloads = new Map(rows.map((row) => [row.seq, row.payload]));
    const textOf = (
      seq: unknown,
      key: 'input' | 'error',
      read: (payload: string) => string,
    ): Answer => {
      const payload = typeof seq === 'number' ? payloads.get(seq) : undefined;
      return typeof seq !== 'number' || payload === undefined
        ? {}
        : { [key]: clip(read(payload), FAILED_SPAN_TEXT_CHARS, seq) };
    };
    return new Map(
      failed.map((span) => [
        span,
        {
          ...textOf(span.seq, 'input', (payload) =>
            payloadFieldText(payload, 'input'),
          ),
          ...textOf(span.resultSeq, 'error', toolResultText),
        },
      ]),
    );
  }

  /**
   * view=failures and view=userMessages: one answer over every run the
   * analysis reads (or the one `runId` names), folded at cursor 0, masked
   * whole and kept for its later pages like view=runs.
   */
  private async acrossRuns(
    turn: AnalysisReadScope,
    args: ReadAnalyzedThreadArgs,
    startedAt: number,
  ): Promise<Answer> {
    const failures = args.view === 'failures';
    const listKey = failures ? 'groups' : 'messages';
    const cursor = args.cursor ?? 0;
    const deadline = this.lifecycleDeadline(startedAt);
    const unchecked: Answer = {
      pageKind: 'records',
      note: UNCHECKED_NOTE,
      [listKey]: [],
      next: { cursor },
    };
    const runs = await beforeDeadline(
      () => this.runsToRead(turn, args.runId),
      deadline,
    );
    if (runs === RUN_OUT_OF_TIME) {
      return unchecked;
    }
    if ('error' in runs) {
      return runs;
    }
    const key = JSON.stringify([args.view, runs, args.tool ?? null]);
    if (cursor > 0) {
      const kept = this.keptRuns(key);
      if (
        kept !== null &&
        listingOf(kept, listKey) === Math.floor(cursor / LISTING_STRIDE)
      ) {
        const lost = await beforeDeadline(
          () => this.lostARun(runs, kept),
          deadline,
        );
        if (lost === RUN_OUT_OF_TIME) {
          return unchecked;
        }
        if (!lost) {
          return listingPage(kept, listKey, cursor % LISTING_STRIDE);
        }
      }
      return {
        error: 'RUNS_CHANGED',
        message: `That answer is no longer held — read view=${args.view} again without cursor.`,
      };
    }
    const answer = maskedAnswer(
      failures
        ? await this.failures(runs, args.tool, deadline)
        : await this.userMessages(runs),
    );
    // A part is never kept for later pages: the next call reads on.
    return answer.threadsNotRead === undefined
      ? listingPage(this.keepAnswer(key, answer), listKey, 0)
      : { ...recordsPage(answer, listKey, 0), next: { cursor: 0 } };
  }

  /** Whether a run the kept answer was built from has been deleted since. */
  private async lostARun(
    runs: readonly AnalysedRun[],
    kept: Answer,
  ): Promise<boolean> {
    const alive = await this.runDao.existingIds(
      runs.map(({ runId }) => runId),
      this.em.fork(),
    );
    const gone = new Set(kept.threadsGone as string[] | undefined);
    return runs.some(({ runId }) => !alive.has(runId) && !gone.has(runId));
  }

  /** The runs a cross-run view reads: the one `runId` names, else every analysed run. */
  private async runsToRead(
    turn: AnalysisReadScope,
    runId: string | undefined,
  ): Promise<AnalysedRun[] | { error: string; message: string }> {
    if (runId !== undefined) {
      const source = await this.readSourceOf(turn, runId);
      return 'error' in source
        ? source
        : [
            {
              runId: source.sourceRunId,
              snapshotSeq: source.snapshotSeq,
              working: source.sourceWorking,
            },
          ];
    }
    return (
      turn.system?.runs ??
      turn.team?.runs ?? [
        {
          runId: turn.sourceRunId,
          snapshotSeq: turn.snapshotSeq,
          working: turn.sourceWorking,
        },
      ]
    );
  }

  /**
   * Every failed tool call of `runs`, grouped by tool and error signature; a
   * run not read in the call's time is named in `threadsNotRead`.
   */
  private async failures(
    runs: readonly AnalysedRun[],
    tool: string | undefined,
    deadline: number,
  ): Promise<Answer> {
    const { calls, groups, gone, notRead } = await this.failureGroups(
      runs,
      tool,
      deadline,
    );
    const byTool = new Map<string, { failed: number; groups: number }>();
    for (const group of groups) {
      const entry = byTool.get(group.tool) ?? { failed: 0, groups: 0 };
      entry.failed += group.count;
      entry.groups += 1;
      byTool.set(group.tool, entry);
    }
    return {
      note: FAILURES_NOTE,
      ...(notRead.length === 0
        ? {}
        : { partial: FAILURES_PARTIAL, threadsNotRead: notRead }),
      threadsRead: runs.length - gone.length - notRead.length,
      ...(gone.length === 0 ? {} : { threadsGone: gone }),
      ...(tool === undefined ? {} : { tool }),
      failedCalls: calls.length,
      singleCallGroups: groups.filter((group) => group.count === 1).length,
      byTool: [...byTool]
        .map(([name, figures]) => ({ tool: name, ...figures }))
        .sort((a, b) => b.failed - a.failed || a.tool.localeCompare(b.tool)),
      groups,
    };
  }

  /**
   * The source thread's failed calls of geniro's own tools that a refusal left
   * undone: the call was never made again in its turn, or made again without
   * some of its input — one per failed call, oldest first.
   */
  async undoneHostToolFailures(
    run: AnalysedRun,
  ): Promise<{ tool: string; seq: number; retry: FailureRetry | null }[]> {
    const { groups } = await this.failureGroups([run], undefined);
    return undoneFailuresOf(
      groups,
      `mcp__${HOST_MCP_SERVER_NAME}__`,
      HOST_EXECUTE_TOOL,
    );
  }

  /**
   * Why the call at `laterSeq` did not carry what the failed call at
   * `failedSeq` left undone, or null when it did: a later call of the same
   * tool that succeeded and sent every input key the failed call lost —
   * those its retry dropped, or all of its keys when it had no retry.
   */
  async madeGoodGap(
    run: AnalysedRun,
    failedSeq: number,
    laterSeq: number,
    retry: FailureRetry | null,
  ): Promise<string | null> {
    const reading = await this.timelines.read(
      run.runId,
      run.snapshotSeq,
      run.working,
    );
    const spans = reading?.timeline.tools ?? [];
    const failed = spans.find((span) => span.seq === failedSeq);
    const later = spans.find((span) => span.seq === laterSeq);
    if (failed === undefined || later === undefined || laterSeq <= failedSeq) {
      return `seq ${laterSeq} is no tool call after ${failedSeq}`;
    }
    if (later.name !== failed.name) {
      return `seq ${laterSeq} is a call of ${later.name}, not of ${failed.name}`;
    }
    if (later.failed) {
      return `the call at seq ${laterSeq} failed too`;
    }
    const inputs = new Map(
      (
        await this.itemDao.rowsAtSeqs(
          run.runId,
          [failedSeq, laterSeq],
          run.snapshotSeq,
          this.em.fork(),
        )
      ).map((row) => [row.seq, inputKeysOf(row.payload)]),
    );
    const lost = retry?.dropped ?? inputs.get(failedSeq) ?? [];
    const sent = (inputs.get(laterSeq) ?? []).map((key) =>
      key.slice(0, RETRY_KEY_CHARS),
    );
    const missing = lost.filter((key) => !sent.includes(key));
    return missing.length === 0
      ? null
      : `the call at seq ${laterSeq} did not send ${missing.join(', ')} either`;
  }

  /**
   * The failed calls of `runs` and their groups. With a `deadline`, no read
   * can outlast it: a run whose reads did not end in time is in `notRead`,
   * what was read before it is kept.
   */
  private async failureGroups(
    runs: readonly AnalysedRun[],
    tool: string | undefined,
    deadline?: number,
  ): Promise<{
    calls: HeldFailure[];
    groups: FailureGroup[];
    gone: string[];
    notRead: string[];
  }> {
    const named = tool?.toLowerCase();
    const calls: HeldFailure[] = [];
    const gone: string[] = [];
    const notRead: string[] = [];
    const snapshots = new Map<string, number>();
    const readUntil =
      deadline === undefined ? undefined : deadline - FAILURES_ASSEMBLY_MS;
    const alive = await beforeDeadline(
      () =>
        this.runDao.existingIds(
          runs.map(({ runId }) => runId),
          this.em.fork(),
        ),
      readUntil,
    );
    for (const analysed of runs) {
      const failures =
        alive === RUN_OUT_OF_TIME
          ? alive
          : alive.has(analysed.runId)
            ? await this.failedCallsBy(analysed, readUntil)
            : null;
      if (failures === null) {
        gone.push(analysed.runId);
        continue;
      }
      if (failures === RUN_OUT_OF_TIME) {
        notRead.push(analysed.runId);
        continue;
      }
      snapshots.set(analysed.runId, analysed.snapshotSeq);
      for (const call of failures) {
        if (named === undefined || call.tool.toLowerCase().includes(named)) {
          calls.push(call);
        }
      }
    }
    const yieldTurn = eventLoopSlicer();
    await yieldTurn();
    const grouped = groupFailures(calls, FAILED_SPAN_TEXT_CHARS);
    await yieldTurn();
    const groups = await this.withRetries(grouped, calls, snapshots, deadline);
    return { calls, groups, gone, notRead };
  }

  /**
   * A run's failed calls, read once for the analysis; null when it is gone, or
   * RUN_OUT_OF_TIME. A read still going at `readUntil` goes on, so the next
   * call finds it done; none is started past it.
   */
  private async failedCallsBy(
    analysed: AnalysedRun,
    readUntil: number | undefined,
  ): Promise<HeldFailure[] | null | typeof RUN_OUT_OF_TIME> {
    const key = outsideReadBudget(() =>
      this.timelines.snapshotKey(analysed.runId, analysed.snapshotSeq),
    );
    let read = this.failureReads.get(key);
    if (read === undefined && pastDeadline(readUntil)) {
      return RUN_OUT_OF_TIME;
    }
    read ??= this.startFailureRead(key, analysed);
    this.failureReads.delete(key);
    this.failureReads.set(key, read);
    const { failures, pending } = read;
    return failures ?? beforeDeadline(() => pending, readUntil);
  }

  private startFailureRead(key: string, analysed: AnalysedRun): FailureRead {
    const read: FailureRead = {
      pending: outsideReadBudget(() => this.readFailedCalls(analysed)),
    };
    read.pending.then(
      (failures) => {
        if (failures === null) {
          this.failureReads.delete(key);
        } else {
          read.failures = failures;
        }
      },
      () => this.failureReads.delete(key),
    );
    for (const stale of [...this.failureReads.keys()].slice(
      0,
      Math.max(0, this.failureReads.size + 1 - HELD_FAILURE_RUNS),
    )) {
      this.failureReads.delete(stale);
    }
    return read;
  }

  /** Every failed call of one run up to its snapshot, from its tool calls alone. */
  private async readFailedCalls(
    analysed: AnalysedRun,
  ): Promise<HeldFailure[] | null> {
    const em = this.em.fork();
    const run = await this.runDao.getById(analysed.runId, em);
    if (run === null) {
      return null;
    }
    const yieldTurn = eventLoopSlicer();
    const spans = await this.timelines.toolSpans(
      analysed.runId,
      analysed.snapshotSeq,
    );
    await yieldTurn();
    const failed = spans.flatMap((span) => {
      if (!span.failed || span.resultSeq === null) {
        return [];
      }
      const metric = toolMetricOf(
        this.adapters,
        run.id,
        run.agentKind,
        span.name,
        null,
      );
      const label =
        metric.server === null
          ? metric.tool
          : `mcp__${metric.server}__${metric.tool}`;
      return [{ span, label, resultSeq: span.resultSeq }];
    });
    if (failed.length === 0) {
      return [];
    }
    const readings = await failedCallReadings(
      this.itemDao,
      analysed.runId,
      failed.map((entry) => entry.resultSeq),
      analysed.snapshotSeq,
      em,
      yieldTurn,
    );
    const read = failed.map((entry) => ({
      ...entry,
      reading: readings.get(entry.resultSeq) ?? null,
    }));
    const madeIn = new Map<
      string,
      { callId: string | null; error: string; label: string }[]
    >();
    for (const { label, reading } of read) {
      if (reading !== null && reading.parentCallId !== null) {
        const made = madeIn.get(reading.parentCallId) ?? [];
        made.push({ callId: reading.callId, error: reading.error, label });
        madeIn.set(reading.parentCallId, made);
      }
    }
    const endings = (
      await this.itemDao.turnEndingsAfter(
        analysed.runId,
        failed[0]!.span.seq,
        em,
      )
    ).filter((ending) => ending.seq <= analysed.snapshotSeq);
    await yieldTurn();
    const retryOf = retryFinder(spans, endings);
    return read.map(({ span, label, resultSeq, reading }) => {
      const failure = reading?.scriptFailure ?? null;
      const handedOn =
        failure === null || reading === null || reading.callId === null
          ? undefined
          : handedOnCallOf(failure, madeIn.get(reading.callId) ?? []);
      const error = failure?.message ?? reading?.error ?? '';
      const retry = retryOf(span);
      return {
        runId: analysed.runId,
        seq: span.seq,
        resultSeq,
        at: iso(span.startMs),
        tool: label,
        signature: errorSignature(error),
        error: error.slice(0, FAILED_SPAN_TEXT_CHARS + 1),
        ...(failure === null
          ? {}
          : {
              cause: handsOnCall(failure)
                ? {
                    rootTool: handedOn?.label ?? null,
                    errorCode: errorCodeOf(failure.message),
                  }
                : { rootTool: label, errorCode: failure.kind },
            }),
        retry: retry === null ? null : { seq: retry.seq, failed: retry.failed },
      };
    });
  }

  /**
   * `groups` with each example's `retry`, its two inputs read through
   * `rowsAtSeqs`; a script's wrapper group carries none, its tool's own group
   * does, and a run whose inputs did not arrive by `deadline` leaves its
   * examples that retried without one.
   */
  private async withRetries(
    groups: readonly FailureGroup[],
    calls: readonly HeldFailure[],
    snapshots: ReadonlyMap<string, number>,
    deadline: number | undefined,
  ): Promise<FailureGroup[]> {
    const wrapper = `mcp__${HOST_MCP_SERVER_NAME}__${HOST_EXECUTE_TOOL}`;
    const takesRetry = (group: FailureGroup): boolean =>
      !('rootTool' in group) && group.tool !== wrapper;
    const refOf = (runId: string, seq: number): string =>
      `${runId}\u0000${seq}`;
    // The first of several calls on one seq, which `(runId, seq)` allows.
    const byRef = new Map(
      calls.toReversed().map((call) => [refOf(call.runId, call.seq), call]),
    );
    const wanted = new Map<string, Set<number>>();
    for (const group of groups.filter(takesRetry)) {
      for (const example of group.examples) {
        const retry = byRef.get(refOf(example.runId, example.seq))?.retry;
        if (retry) {
          const seqs = wanted.get(example.runId) ?? new Set<number>();
          wanted.set(example.runId, seqs.add(example.seq).add(retry.seq));
        }
      }
    }
    const inputs = new Map<string, Map<number, string[]>>();
    const em = this.em.fork();
    for (const [runId, seqs] of wanted) {
      const rows = await beforeDeadline(
        () =>
          this.itemDao.rowsAtSeqs(runId, [...seqs], snapshots.get(runId)!, em),
        deadline,
      );
      if (rows !== RUN_OUT_OF_TIME) {
        inputs.set(
          runId,
          new Map(rows.map((row) => [row.seq, inputKeysOf(row.payload)])),
        );
      }
    }
    const retryOf = (
      runId: string,
      seq: number,
    ): FailureRetry | null | undefined => {
      const retry = byRef.get(refOf(runId, seq))?.retry;
      if (!retry) {
        return retry;
      }
      const keys = inputs.get(runId);
      return keys === undefined
        ? undefined
        : {
            ...retry,
            ...retryKeyChange(keys.get(seq) ?? [], keys.get(retry.seq) ?? []),
          };
    };
    return groups.map((group) =>
      takesRetry(group)
        ? {
            ...group,
            examples: group.examples.map((example) => {
              const retry = retryOf(example.runId, example.seq);
              return retry === undefined ? example : { ...example, retry };
            }),
          }
        : group,
    );
  }

  /** What the user said in each of `runs`, oldest first per thread, each message clipped. */
  private async userMessages(runs: readonly AnalysedRun[]): Promise<Answer> {
    const yieldTurn = eventLoopSlicer();
    const messages: Answer[] = [];
    const gone: string[] = [];
    for (const analysed of runs) {
      const em = this.em.fork();
      if ((await this.runDao.getById(analysed.runId, em)) === null) {
        gone.push(analysed.runId);
        continue;
      }
      for (const row of await this.itemDao.userMessagesInOrder(
        analysed.runId,
        em,
      )) {
        if (row.seq > analysed.snapshotSeq) {
          continue;
        }
        const text = payloadText(row.payload);
        messages.push({
          runId: analysed.runId,
          seq: row.seq,
          at: row.createdAt.toISOString(),
          text:
            text.length <= USER_MESSAGE_CHARS
              ? text
              : `${text.slice(0, USER_MESSAGE_CHARS)}… [+${text.length - USER_MESSAGE_CHARS} chars — view=item runId=${analysed.runId} seq=${row.seq}]`,
        });
      }
      await yieldTurn();
    }
    return {
      note: USER_MESSAGES_NOTE,
      threadsRead: runs.length - gone.length,
      ...(gone.length === 0 ? {} : { threadsGone: gone }),
      userMessages: messages.length,
      messages,
    };
  }

  private async items(
    source: AnalysisSource,
    args: ReadAnalyzedThreadArgs,
    em: EntityManager,
  ): Promise<Answer> {
    const fromTime =
      args.fromTime === undefined ? undefined : new Date(args.fromTime);
    if (fromTime !== undefined && Number.isNaN(fromTime.getTime())) {
      return { error: 'INVALID_ARGS', message: 'fromTime is not an ISO time.' };
    }
    const kinds = args.kinds?.filter(
      (kind): kind is ItemKind => ItemKindSchema.safeParse(kind).success,
    );
    const rows = await this.itemDao.analysisPage(
      source.sourceRunId,
      {
        afterSeq: args.afterSeq ?? -1,
        maxSeq: source.snapshotSeq,
        limit: ITEMS_READ_LIMIT,
        ...(fromTime === undefined ? {} : { fromTime }),
        ...(args.memberId === undefined
          ? {}
          : { memberId: args.memberId === CHAT_LANE ? null : args.memberId }),
        ...(kinds === undefined || kinds.length === 0 ? {} : { kinds }),
        ...(args.role === undefined ? {} : { role: args.role }),
      },
      em,
    );
    const cap = args.limit ?? ITEMS_READ_LIMIT;
    const page: Answer[] = [];
    let used = ENVELOPE_BYTES;
    let last: number | null = null;
    for (const row of rows) {
      const entry = itemEntry(row);
      const size = bytes(entry) + 1;
      if (page.length >= cap || (page.length > 0 && used + size > PAGE_BYTES)) {
        break;
      }
      page.push(entry);
      used += size;
      last = row.seq;
    }
    const more =
      last !== null &&
      (page.length < rows.length ||
        (rows.length === ITEMS_READ_LIMIT && last < source.snapshotSeq));
    return {
      pageKind: 'records',
      snapshotSeq: source.snapshotSeq,
      items: page,
      next: more ? { afterSeq: last } : null,
    };
  }

  private async item(
    source: AnalysisSource,
    args: ReadAnalyzedThreadArgs,
    em: EntityManager,
  ): Promise<Answer> {
    if (args.seq === undefined) {
      return { error: 'INVALID_ARGS', message: 'view=item needs seq.' };
    }
    if (args.seq > source.snapshotSeq) {
      return {
        error: 'PAST_SNAPSHOT',
        message: `seq ${args.seq} is past this analysis's snapshot (${source.snapshotSeq}).`,
      };
    }
    const row = await this.itemDao.rowAtSeq(source.sourceRunId, args.seq, em);
    if (row === null) {
      return { error: 'NOT_FOUND', message: `no row at seq ${args.seq}.` };
    }
    const { text, pageKind } = payloadPage(row.payload);
    return chunkOf(
      {
        seq: row.seq,
        kind: row.kind,
        role: row.role,
        node: laneOf(row.memberId),
        at: row.createdAt.toISOString(),
      },
      text,
      args.offset ?? 0,
      pageKind,
    );
  }
}

/**
 * What a page of `read_analyzed_thread` holds: a whole answer (`value`), a
 * page of records whose `next` reads the following records (`records`), or
 * one part of one document whose `text` parts join, following `next` until
 * `lastPart`, into JSON (`jsonChunk`) or plain text (`textChunk`).
 */
export type AnalysisPageKind = 'value' | 'records' | AnalysisChunkKind;
export type AnalysisChunkKind = 'jsonChunk' | 'textChunk';

/**
 * One page-sized chunk of a long text from `offset`, under `header`. JSON
 * escaping can grow text past its length in characters, so the chunk shrinks
 * until the encoded answer fits a page.
 */
export function chunkOf(
  header: Answer,
  text: string,
  offset: number,
  pageKind: AnalysisChunkKind,
  /** What `next` carries beside its offset. */
  carry: Answer = {},
): Answer {
  const head = { pageKind, ...header, total: text.length, offset };
  let size = PAGE_BYTES - bytes(head) - ENVELOPE_BYTES;
  for (;;) {
    const chunk = text.slice(offset, offset + size);
    const end = offset + chunk.length;
    const answer = {
      ...head,
      text: chunk,
      lastPart: end >= text.length,
      next: end < text.length ? { offset: end, ...carry } : null,
    };
    if (bytes(answer) <= PAGE_BYTES || size <= 1_000) {
      return answer;
    }
    size = Math.floor(size * 0.8);
  }
}

/** An answer as it is, or — past a page — chunked JSON the reader joins. */
export function pagedAnswer(
  answer: Answer,
  offset: number,
  carry: Answer = {},
): Answer {
  if (offset === 0 && bytes(answer) <= PAGE_BYTES) {
    return answer;
  }
  return chunkOf(
    {
      note: 'This answer is longer than one page: join the `text` of every chunk (follow `next` with every field it holds), then parse it as JSON.',
    },
    JSON.stringify(answer),
    offset,
    'jsonChunk',
    carry,
  );
}

function answerVersion(answer: Answer): string {
  return createHash('sha1')
    .update(JSON.stringify(answer))
    .digest('hex')
    .slice(0, 16);
}

/** Which listing an answer's records are: a cursor cut from another is refused. */
function listingOf(answer: Answer, listKey: string): number {
  const records = JSON.stringify(answer[listKey]);
  return 1 + createHash('sha256').update(records).digest().readUIntBE(0, 3);
}

/** A page of a cross-run answer whose `next.cursor` continues only its listing. */
function listingPage(answer: Answer, listKey: string, index: number): Answer {
  const page = recordsPage(answer, listKey, index);
  const next = page.next as { cursor: number } | null;
  return next === null
    ? page
    : {
        ...page,
        next: {
          cursor: listingOf(answer, listKey) * LISTING_STRIDE + next.cursor,
        },
      };
}

/**
 * One page of an answer's `listKey` records from `cursor`, under the
 * byte budget; the rest of the answer rides on the first page only.
 */
function recordsPage(answer: Answer, listKey: string, cursor: number): Answer {
  const records = (answer[listKey] as Answer[] | undefined) ?? [];
  const header = Object.fromEntries(
    Object.entries(answer).filter(([key]) => key !== listKey),
  );
  const page: Answer[] = [];
  let used = ENVELOPE_BYTES + (cursor === 0 ? bytes(header) : 0);
  let index = cursor;
  for (; index < records.length; index += 1) {
    const size = bytes(records[index]) + 1;
    if (page.length > 0 && used + size > PAGE_BYTES) {
      break;
    }
    page.push(records[index]!);
    used += size;
  }
  return {
    pageKind: 'records',
    ...(cursor === 0 ? header : {}),
    from: cursor,
    total: records.length,
    [listKey]: page,
    next: index < records.length ? { cursor: index } : null,
  };
}

function itemEntry(row: Item): Answer {
  return {
    seq: row.seq,
    kind: row.kind,
    ...(row.role === null ? {} : { role: row.role }),
    node: laneOf(row.memberId),
    ...(row.inCall === null || row.inCall === '' ? {} : { inCall: row.inCall }),
    at: row.createdAt.toISOString(),
    text: clip(payloadText(row.payload), ITEM_TEXT_CHARS, row.seq),
  };
}

type TurnUsage = Pick<
  RunWaterfallTurn,
  | 'memberId'
  | 'inputTokens'
  | 'outputTokens'
  | 'cacheReadTokens'
  | 'costUsd'
  | 'estimatedCostUsd'
>;

/**
 * The tokens and money the CLI reported, summed over every turn — or one
 * member's when `nodeId` is given. A figure no turn reported stays null: not
 * measured is not zero.
 */
function usageOf(
  turns: readonly TurnUsage[],
  memberId?: string | null,
): {
  inputTokens: number | null;
  outputTokens: number | null;
  cacheReadTokens: number | null;
  costUsd: number | null;
  /** Of {@link costUsd}, the part geniro priced from tokens; null when none. */
  estimatedCostUsd: number | null;
} {
  const own = turns.filter(
    (turn) => memberId === undefined || turn.memberId === memberId,
  );
  const sum = (pick: (turn: TurnUsage) => number | null): number | null =>
    own.reduce<number | null>((total, turn) => {
      const value = pick(turn);
      return value === null ? total : (total ?? 0) + value;
    }, null);
  return {
    inputTokens: sum((turn) => turn.inputTokens),
    outputTokens: sum((turn) => turn.outputTokens),
    cacheReadTokens: sum((turn) => turn.cacheReadTokens),
    costUsd: sum((turn) => turn.costUsd),
    estimatedCostUsd: sum((turn) => turn.estimatedCostUsd),
  };
}

function maxContext(
  turns: readonly { memberId: string | null; contextTokens: number | null }[],
  memberId: string | null,
): number | null {
  let max: number | null = null;
  for (const turn of turns) {
    if (turn.memberId === memberId && turn.contextTokens !== null) {
      max = Math.max(max ?? 0, turn.contextTokens);
    }
  }
  return max;
}

/** An answer past `budget` with each goal's evidence clipped, keeping every goal. */
function withClippedGoalEvidence(answer: Answer, budget: number): Answer {
  const goals = answer.goals;
  if (!Array.isArray(goals) || bytes(answer) <= budget) {
    return answer;
  }
  let clipped = false;
  const shorter = (goals as { evidence: string | null }[]).map((goal) => {
    const evidence = goal.evidence;
    if (evidence === null || evidence.length <= OVERVIEW_GOAL_EVIDENCE_CHARS) {
      return goal;
    }
    clipped = true;
    return {
      ...goal,
      evidence: `${evidence.slice(0, OVERVIEW_GOAL_EVIDENCE_CHARS)}… [+${evidence.length - OVERVIEW_GOAL_EVIDENCE_CHARS} chars]`,
    };
  });
  return clipped
    ? {
        ...answer,
        goals: shorter,
        shortened: {
          goalEvidence: `clipped to ${OVERVIEW_GOAL_EVIDENCE_CHARS} characters each`,
        },
      }
    : answer;
}

/**
 * Shorten the named lists, largest first, until the answer fits `budget`, and
 * touch `lastResort` only once none of `lists` can shrink further. Each list
 * says how much of it was kept, beside whatever `shortened` the answer carries.
 */
export function fitToBudget(
  answer: Answer,
  lists: readonly string[],
  budget: number,
  lastResort: readonly string[] = [],
): Answer {
  const out: Answer = { ...answer };
  const totals = new Map<string, number>();
  for (const key of [...lists, ...lastResort]) {
    const list = out[key];
    if (Array.isArray(list)) {
      totals.set(key, list.length);
    }
  }
  // The `shortened` note is part of what is measured: added after the loop,
  // it could carry a fitted answer past the budget.
  const noted = (candidate: Answer): Answer => {
    const kept: Record<string, unknown> = { ...asRecord(answer.shortened) };
    for (const [key, total] of totals) {
      const length = (candidate[key] as unknown[]).length;
      if (length < total) {
        kept[key] = `${length} of ${total}`;
      }
    }
    return Object.keys(kept).length === 0
      ? candidate
      : { ...candidate, shortened: kept };
  };
  const longestOf = (keys: readonly string[]): string | null => {
    let longest: string | null = null;
    for (const key of keys) {
      const list = out[key];
      if (
        totals.has(key) &&
        (list as unknown[]).length > 1 &&
        (longest === null || bytes(list) > bytes(out[longest]))
      ) {
        longest = key;
      }
    }
    return longest;
  };
  while (bytes(noted(out)) > budget) {
    const longest = longestOf(lists) ?? longestOf(lastResort);
    if (longest === null) {
      break;
    }
    const list = out[longest] as unknown[];
    out[longest] = list.slice(0, Math.max(1, Math.floor(list.length / 2)));
  }
  return noted(out);
}
