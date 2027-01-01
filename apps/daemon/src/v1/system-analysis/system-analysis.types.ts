import { z } from 'zod';

import {
  AgentFlagRunKindSchema,
  AgentFlagWireSchema,
  DigestToolUsageSchema,
  ItemWireSchema,
  MAX_RECOMMENDATIONS,
  RecommendationIdSchema,
  RunWireSchema,
  ScriptTurnsSchema,
} from '../agents/chat.types';
import {
  AnalysedRunsLimitQuerySchema,
  AnalysedRunsLimitSchema,
  analyzeThreadSchema,
} from '../agents/dto/chat.dto';

/** Most of geniro's own threads (thread and team analyses, lessons reflections and checks, earlier system analyses) one system analysis reads, beside the user's. */
export const SYSTEM_DIGEST_SYSTEM_THREADS = 10;
/** Candidates whose transcripts a digest reads for refused approvals. */
export const SYSTEM_DIGEST_PAYLOAD_CANDIDATES = 200;
/** Flags of deleted threads a digest still lists. */
export const SYSTEM_DIGEST_GONE_FLAGS = 20;
/** Failed tools listed per thread, the most frequent first. */
export const SYSTEM_DIGEST_TOOLS_PER_THREAD = 5;
/** geniro tool error signatures listed per thread, the most frequent first. */
export const SYSTEM_DIGEST_TOOL_ERRORS_PER_THREAD = 3;
/** geniro tool error signatures listed for the whole period, the most frequent first. */
export const SYSTEM_DIGEST_TOOL_ERRORS = 15;
/** How much of a period error signature's first error text the digest quotes. */
export const SYSTEM_DIGEST_TOOL_ERROR_CHARS = 200;
export const SYSTEM_ANALYSIS_DAYS_MAX = 90;
/** How long a start reuses the digest the scope read built for the same period length. */
export const SYSTEM_DIGEST_REUSE_MS = 5 * 60_000;
/**
 * How long one scope request waits for the period's reading before it answers
 * that the reading still runs. Below the phone gateway's response window
 * (`DAEMON_RESPONSE_TIMEOUTS.ordinaryMs`), which cuts a longer wait with a 502.
 */
export const SYSTEM_SCOPE_WAIT_MS = 10_000;

/** The signal weights of a thread's score; each counted signal times its weight. */
export const SYSTEM_DIGEST_WEIGHTS = {
  workFlag: 5,
  disagreementFlag: 4,
  failedOutcome: 4,
  unmetGoal: 3,
  refusal: 2,
  failedToolCallsCap: 10,
} as const;

/**
 * Failed tool calls by where the tool came from: geniro's own MCP server,
 * any other MCP server, or the CLI's own tools (shell, file reads and edits),
 * whose failures are mostly ordinary command exits.
 */
export const FailedToolCallsByKindSchema = z
  .object({
    geniro: z.number().int(),
    otherMcp: z.number().int(),
    shell: z.number().int(),
  })
  .meta({ id: 'FailedToolCallsByKind' });
export type FailedToolCallsByKind = z.infer<typeof FailedToolCallsByKindSchema>;

/** Every failed call of one geniro tool failing for one reason, with one of them to open. */
export const DigestToolErrorSchema = z
  .object({
    tool: z.string(),
    signature: z.string(),
    count: z.number().int(),
    /** A failed call's result row: view=item runId=… seq=… reads its error whole. */
    example: z.object({ runId: z.string(), seq: z.number().int() }),
  })
  .meta({ id: 'DigestToolError' });
export type DigestToolError = z.infer<typeof DigestToolErrorSchema>;

export const PeriodToolErrorSchema = DigestToolErrorSchema.extend({
  threads: z.number().int(),
  /** False when every call of it is in a thread outside the digest, which cannot be opened. */
  readable: z.boolean(),
  /** The first call's error text, clipped. */
  error: z.string(),
}).meta({ id: 'PeriodToolError' });
export type PeriodToolError = z.infer<typeof PeriodToolErrorSchema>;

/**
 * Every failure of one geniro tool with one primary cause: a refusal a script
 * passed on is one incident whose call and carrying `execute` are two failed calls.
 */
export const DigestIncidentSchema = z
  .object({
    /** The tool that failed first; `execute` for a script's own error. */
    rootTool: z.string(),
    /** The error's own code, or the kind of a script's own error; null when it is only words. */
    errorCode: z.string().nullable(),
    signature: z.string(),
    incidents: z.number().int(),
    /** The failed calls that recorded them. */
    calls: z.number().int(),
    threads: z.number().int(),
    /** False when every incident of it is in a thread outside the digest, which cannot be opened. */
    readable: z.boolean(),
    /** The first incident's root call's result row. */
    example: z.object({ runId: z.string(), seq: z.number().int() }),
    /** The result row of the `execute` that carried the example's error; null when none did. */
    wrapperSeq: z.number().int().nullable(),
    /** The example's error text, clipped. */
    error: z.string(),
  })
  .meta({ id: 'DigestIncident' });
export type DigestIncident = z.infer<typeof DigestIncidentSchema>;

export const DigestIncidentsSchema = z
  .object({
    /** Every failed call of geniro's own tools in the period: what `totals.failedToolCallsByKind.geniro` counts. */
    rawFailedCalls: z.number().int(),
    /** Their primary causes, over every group. */
    incidents: z.number().int(),
    /** Groups of tool and signature, listed or not. */
    groups: z.number().int(),
    /** The first {@link SYSTEM_DIGEST_TOOL_ERRORS} groups, the most incidents first. */
    rows: z.array(DigestIncidentSchema),
  })
  .meta({ id: 'DigestIncidents' });
export type DigestIncidents = z.infer<typeof DigestIncidentsSchema>;

export const DigestSignalsSchema = z
  .object({
    workFlags: z.number().int(),
    disagreementFlags: z.number().int(),
    outcome: z.enum(['failed', 'partial']).nullable(),
    unmetGoals: z.number().int(),
    refusedApprovals: z.number().int(),
    /** Only on a digest built before the user's disagreements were counted from flags alone. */
    corrections: z.number().int().optional(),
    analysisRefusals: z.number().int(),
    failedToolCalls: z.number().int(),
    /** Absent from a digest built before failures were split. */
    failedToolCallsByKind: FailedToolCallsByKindSchema.optional(),
  })
  .meta({ id: 'DigestSignals' });
export type DigestSignals = z.infer<typeof DigestSignalsSchema>;

export const DigestThreadSchema = z
  .object({
    runId: z.string(),
    title: z.string().nullable(),
    kind: AgentFlagRunKindSchema,
    teamSlug: z.string().nullable(),
    projectId: z.string().nullable(),
    archived: z.boolean(),
    lastActivityAt: z.iso.datetime(),
    score: z.number().int(),
    signals: DigestSignalsSchema,
    failedTools: z.array(
      z.object({
        tool: z.string(),
        mcpServer: z.string().nullable(),
        failures: z.number().int(),
      }),
    ),
    /** Its geniro tool failures by tool and error signature, the most frequent first. */
    geniroToolErrors: z.array(DigestToolErrorSchema).optional(),
    /** The run's newest row when the digest was built: every read of it stops there. */
    snapshotSeq: z.number().int(),
  })
  .meta({ id: 'DigestThread' });
export type DigestThread = z.infer<typeof DigestThreadSchema>;

export const SystemPeriodSchema = z
  .object({
    from: z.iso.datetime(),
    to: z.iso.datetime(),
    days: z.number().int(),
  })
  .meta({ id: 'SystemPeriod' });
export type SystemPeriod = z.infer<typeof SystemPeriodSchema>;

export const SystemDigestTotalsSchema = z
  .object({
    /** Threads active in the period, with or without a signal. */
    threadsInPeriod: z.number().int().optional(),
    /** Threads active in the period with any signal, before the cap. */
    threadsWithSignals: z.number().int(),
    flags: z.number().int(),
    failedToolCalls: z.number().int(),
    failedToolCallsByKind: FailedToolCallsByKindSchema.optional(),
    /** How many tool and error signature groups the period's geniro tool failures form. */
    geniroToolErrorGroups: z.number().int().optional(),
    /** Of the threads with signals, geniro's own: analyses, earlier system analyses included, and lessons chats. */
    systemThreads: z.number().int(),
    /** The usage counters in one line: subjects used, their calls, and never-called subjects. */
    toolUsage: z
      .object({
        subjects: z.number().int(),
        calls: z.number().int(),
        neverCalled: z.number().int(),
      })
      .optional(),
  })
  .meta({ id: 'SystemDigestTotals' });
export type SystemDigestTotals = z.infer<typeof SystemDigestTotalsSchema>;

export const DigestFlagSchema = AgentFlagWireSchema.extend({
  /** False on a flag whose thread the digest does not read. */
  readable: z.boolean().optional(),
}).meta({ id: 'DigestFlag' });

const InstructionLengthsSchema = z.object({
  team: z.number(),
  overlay: z.number(),
  project: z.number(),
  custom: z.number(),
  memoryIndex: z.number(),
  knowledgeIndex: z.number(),
});
export type InstructionLengths = z.infer<typeof InstructionLengthsSchema>;
export const InstructionHealthSchema = z.object({
  sampledRuns: z.number(),
  unreadableTeams: z.number(),
  repeatGroups: z.number(),
  crossSourceRepeats: z.number(),
  comparedScopes: z.number(),
  growingScopes: z.number(),
  largestIncreases: z.array(
    z.object({
      fromRunId: z.string(),
      toRunId: z.string(),
      chars: z.number(),
      delta: InstructionLengthsSchema,
    }),
  ),
  lessons: z.object({
    sampled: z.number(),
    truncated: z.boolean(),
    byDestination: z.record(z.string(), z.number()),
    savedChars: z.record(z.string(), z.number()),
    repeatedRules: z.number(),
    skippedDuplicates: z.number(),
    overlaps: z.number(),
    refinements: z.number(),
    brokenAgain: z.number(),
    unavailableTargets: z.number(),
  }),
  knowledge: z
    .object({
      active: z.number(),
      notReadSinceStart: z.number(),
      unreviewed: z.number(),
    })
    .nullable(),
});
export type InstructionHealth = z.infer<typeof InstructionHealthSchema>;

/** What a system analysis was started on, frozen onto its run (`Run.analysisDigest`). */
export const SystemDigestSchema = z
  .object({
    period: SystemPeriodSchema,
    instructionHealth: InstructionHealthSchema.optional(),
    totals: SystemDigestTotalsSchema,
    /** Every flag of the period on a thread that still exists, oldest first. */
    flags: z.array(DigestFlagSchema),
    /** Flags of threads deleted since, which can be read only here. */
    goneFlags: z.array(AgentFlagWireSchema),
    /** Flags of the period this digest lists nowhere. */
    excludedFlags: z.number().int().optional(),
    excludedFlagsReason: z.string().optional(),
    /** The period's geniro tool failures by tool and error signature, the most frequent first. */
    geniroToolErrors: z.array(PeriodToolErrorSchema).optional(),
    /** The same failures by primary cause, so a script's passed-on refusal counts once. Absent from a digest built before incidents. */
    geniroIncidents: DigestIncidentsSchema.optional(),
    /** Every tool and capability's use, counted for good rather than over the period. */
    toolUsage: DigestToolUsageSchema.optional(),
    /** Turns with and without scripts over the period, per agent and model. */
    scriptTurns: ScriptTurnsSchema.optional(),
    threads: z.array(DigestThreadSchema),
  })
  .meta({ id: 'SystemDigest' });
export type SystemDigest = z.infer<typeof SystemDigestSchema>;

export const SystemAnalysisScopeQuerySchema = z.object({
  days: z.coerce.number().int().min(1).max(SYSTEM_ANALYSIS_DAYS_MAX),
  maxThreads: AnalysedRunsLimitQuerySchema.optional(),
  /** The reading an earlier answer named: its result is handed over instead of reading the period again. */
  readingId: z.string().optional(),
});

export const SystemAnalysisScopeSchema = z
  .object({
    period: SystemPeriodSchema,
    totals: SystemDigestTotalsSchema,
    threads: z.array(DigestThreadSchema),
    maxThreads: AnalysedRunsLimitSchema,
  })
  .meta({ id: 'SystemAnalysisScope' });
export type SystemAnalysisScope = z.infer<typeof SystemAnalysisScopeSchema>;

export const SystemAnalysisScopeAnswerSchema = z.object({
  /** Names this reading of the period; sent back to go on waiting for it. */
  readingId: z.string(),
  /** Null while the period is still being read: ask again with `readingId`. */
  scope: SystemAnalysisScopeSchema.nullable(),
});
export type SystemAnalysisScopeAnswer = z.infer<
  typeof SystemAnalysisScopeAnswerSchema
>;

/** `POST /v1/system-analyses`: the analysis agent's setup, as "Analyze thread" takes it, and the period. */
export const StartSystemAnalysisSchema = analyzeThreadSchema
  .omit({ cwd: true, images: true })
  .extend({
    days: z.number().int().min(1).max(SYSTEM_ANALYSIS_DAYS_MAX),
    maxThreads: AnalysedRunsLimitSchema.optional(),
  });
export type StartSystemAnalysis = z.infer<typeof StartSystemAnalysisSchema>;

export const SYSTEM_ANALYSIS_STATUSES = [
  'running',
  'waiting',
  'filed',
  'started',
  'kept',
  /** The picked items went to the analysis agent, and the card is decided. */
  'applied',
  /** It finished with nothing to propose. */
  'empty',
  /** It was stopped before it filed a report. */
  'stopped',
  'failed',
] as const;

export const SystemAnalysisStatusSchema = z
  .enum(SYSTEM_ANALYSIS_STATUSES)
  .meta({ id: 'SystemAnalysisStatus' });
export type SystemAnalysisStatus = z.infer<typeof SystemAnalysisStatusSchema>;

/** One past system analysis, as Settings lists it. */
export const SystemAnalysisRowSchema = z
  .object({
    run: RunWireSchema,
    period: SystemPeriodSchema.nullable(),
    threadsRead: z.number().int(),
    proposals: z.number().int(),
    status: SystemAnalysisStatusSchema,
    filed: z.number().int(),
    started: z.number().int(),
    /** Items of the report the analysis agent applied. */
    applied: z.number().int(),
    failed: z.number().int(),
    /** What the analysis cost so far; null when its CLI measured none of it. */
    costUsd: z.number().nullable(),
  })
  .meta({ id: 'SystemAnalysisRow' });
export type SystemAnalysisRow = z.infer<typeof SystemAnalysisRowSchema>;

export const SystemAnalysisListSchema = z.object({
  analyses: z.array(SystemAnalysisRowSchema),
  /** The `before` that reads the next page; null when none is left. */
  next: z.iso.datetime().nullable(),
});
export type SystemAnalysisList = z.infer<typeof SystemAnalysisListSchema>;

export const SystemAnalysisListQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(3),
  before: z.iso.datetime().optional(),
});

export const SYSTEM_APPLY_ACTIONS = ['cards', 'implement', 'report'] as const;
export const SystemApplyActionSchema = z
  .enum(SYSTEM_APPLY_ACTIONS)
  .meta({ id: 'SystemApplyAction' });
export type SystemApplyAction = z.infer<typeof SystemApplyActionSchema>;

export const SystemApplySchema = z.object({
  cardSeq: z.number().int().min(0),
  ids: z.array(RecommendationIdSchema).max(MAX_RECOMMENDATIONS),
  action: SystemApplyActionSchema,
  projectId: z.string().min(1).optional(),
  clientMessageId: z.string().min(1).max(200),
});
export type SystemApply = z.infer<typeof SystemApplySchema>;

export const SystemApplyOutcomeSchema = z
  .object({
    id: RecommendationIdSchema,
    status: z.enum(['applied', 'skipped', 'failed']),
    taskId: z.string().optional(),
    identifier: z.string().optional(),
    reason: z.string().optional(),
  })
  .meta({ id: 'SystemApplyOutcome' });
export type SystemApplyOutcome = z.infer<typeof SystemApplyOutcomeSchema>;

export const SystemApplyResultSchema = z.object({
  /** The Apply row written for the press; null when every picked item failed to file, so the card stays open for another press. */
  apply: ItemWireSchema.nullable(),
  outcomes: z.array(SystemApplyOutcomeSchema),
});
export type SystemApplyResult = z.infer<typeof SystemApplyResultSchema>;

/** `read_analyzed_thread view=history` on a system turn: every earlier system item, newest first. */
export const SystemHistorySchema = z.object({
  /** Earlier system analyses with an item in the ledger. */
  analyses: z.number().int(),
  items: z.array(
    z.object({
      chatRunId: z.string(),
      cardSeq: z.number().int(),
      filedAt: z.iso.datetime(),
      id: z.string(),
      target: z.string(),
      location: z.string(),
      title: z.string(),
      rootCause: z.string(),
      status: z.string(),
      note: z.string().nullable(),
      applyAction: z
        .enum(['filed', 'start_requested', 'started', 'kept'])
        .nullable(),
      /** The board card a geniro item was filed as, and the column it sits in now. */
      card: z
        .object({
          taskId: z.string(),
          column: z.string().nullable(),
          deleted: z.boolean(),
        })
        .nullable(),
    }),
  ),
});
export type SystemHistory = z.infer<typeof SystemHistorySchema>;

/**
 * The `system_analyses_changed` broadcast: a system analysis was started, its
 * report applied, or a card it filed started or failed to start.
 *
 * TWIN PARSER: `parseSystemAnalysesChanged` in `apps/ui/src/renderer/daemon-client.ts`.
 */
export interface SystemAnalysesChangedEvent {
  runId: string;
}
