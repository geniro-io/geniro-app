import { Logger } from '@nestjs/common';

import { HOST_ANALYZED_THREAD_TOOL } from '../../../agents/chat.types';
import type { AnalysisBroker } from '../../../agents/services/analysis.broker';
import {
  LIFECYCLE_READ_MARGIN_MS,
  maskedAnswer,
  pagedAnswer,
  type ThreadReaderService,
} from '../../../agents/services/thread-reader.service';
import { analysedRunIdsOf } from '../../../agents/utils/analysed-runs';
import {
  beforeDeadline,
  budgetedReads,
  ReadTimeSpent,
  RUN_OUT_OF_TIME,
  withReadBudget,
} from '../../../agents/utils/before-deadline';
import type { TeamHistoryService } from '../../../stats/services/team-history.service';
import type { SystemAnalysisHistoryService } from '../../../system-analysis/services/system-analysis-history.service';
import type { TeamChangeService } from '../../../teams/services/team-change.service';
import type { TeamInstructionReviewService } from '../../../teams/services/team-instruction-review.service';
import type {
  McpCallContext,
  McpListContext,
  McpToolResult,
} from '../../mcp.types';
import { BaseMcpTool } from '../base-mcp-tool';
import { readAnalyzedThreadInstructions } from './read-analyzed-thread.instructions';
import {
  analyzedThreadResultText,
  historyAnswer,
  instructionsAnswer,
  otherRunsAnswer,
  readAnalyzedThreadArgs,
  spendAnswer,
  toolUsageAnswer,
} from './read-analyzed-thread.reader';
import { readAnalyzedThreadSchema } from './read-analyzed-thread.schema';

/** How long after the read deadline the answer may still leave: half the margin the deadline keeps before the CLI hands the call back. */
const ANSWER_GRACE_MS = LIFECYCLE_READ_MARGIN_MS / 2;

const READ_TIME_SPENT = {
  error: 'READ_TIME_SPENT',
  message:
    'This read did not finish inside the tool call’s time, so it stopped before reading more and shows nothing partial. Read a narrower part — one run (runId), one page (offset), one section — or read it again.',
};

const NOT_A_TEAM = {
  error: 'NOT_A_TEAM',
  message: 'The analysed thread is a plain chat (or is gone): it has no team.',
};

/**
 * `read_analyzed_thread` — an analysis chat's paged read of the one thread it
 * analyses, or of a team analysis's runs and any other run of that team it
 * names. Offered only while an analysis turn runs, and carries no
 * `readOnlyHint` (codex would skip its approval); its auto-approval is
 * `isHostAnalysisReadCall`'s, scoped by the broker's turn to those sources.
 */
export class ReadAnalyzedThreadTool extends BaseMcpTool {
  readonly name = HOST_ANALYZED_THREAD_TOOL;
  private readonly logger = new Logger(ReadAnalyzedThreadTool.name);

  constructor(
    private analysis: AnalysisBroker,
    private threads: ThreadReaderService,
    private teams: TeamChangeService,
    private history: TeamHistoryService,
    private systemHistory: SystemAnalysisHistoryService,
    private teamText: Pick<TeamInstructionReviewService, 'read'>,
  ) {
    super();
    this.analysis = budgetedReads(analysis);
    this.threads = budgetedReads(threads);
    this.teams = budgetedReads(teams);
    this.history = budgetedReads(history);
    this.systemHistory = budgetedReads(systemHistory);
    this.teamText = budgetedReads(teamText);
  }

  protected isOffered({ runId, memberId }: McpListContext): boolean {
    return this.analysis.canAnalyse(runId, memberId);
  }

  protected instructions(): string {
    return readAnalyzedThreadInstructions();
  }

  protected inputSchema(): Record<string, unknown> {
    return readAnalyzedThreadSchema();
  }

  /**
   * One budget for the whole call: every read starts before the deadline the
   * reader gives a call that began now, and the answer leaves by half the
   * margin after it, before the CLI hands the call back.
   */
  protected async run(
    args: Record<string, unknown>,
    context: McpCallContext,
  ): Promise<McpToolResult> {
    const startedAt = Date.now();
    const deadline = this.threads.readDeadline(startedAt);
    const answered = await beforeDeadline(
      () =>
        withReadBudget(deadline, () => this.answer(args, context, startedAt)),
      deadline + ANSWER_GRACE_MS,
    );
    return answered === RUN_OUT_OF_TIME
      ? this.noteThenJson(analyzedThreadResultText(READ_TIME_SPENT))
      : answered;
  }

  private async answer(
    args: Record<string, unknown>,
    { runId, memberId }: McpCallContext,
    startedAt: number,
  ): Promise<McpToolResult> {
    const read = readAnalyzedThreadArgs(args);
    if (!read.ok) {
      return this.invalidArgs(read.error);
    }
    const turn = await this.analysis.turnOf(runId, memberId);
    if ('status' in turn) {
      return this.text(`Nothing to read: ${turn.reason}.`, true);
    }
    try {
      if (turn.system && read.query.view === 'history') {
        return this.noteThenJson(
          analyzedThreadResultText(
            pagedAnswer(
              maskedAnswer({ ...(await this.systemHistory.read(runId)) }),
              read.query.offset ?? 0,
            ),
          ),
        );
      }
      if (
        turn.system &&
        read.query.view === 'digest' &&
        read.query.section !== undefined
      ) {
        const frozen = await this.threads.frozenToolUsage(turn);
        return this.noteThenJson(
          analyzedThreadResultText(
            'error' in frozen
              ? frozen.error
              : toolUsageAnswer(frozen.usage, read.query),
          ),
        );
      }
      if (read.query.view === 'history' || read.query.view === 'spend') {
        const team = await this.threads.analysedTeamOf(turn);
        if (team === null) {
          return this.noteThenJson(analyzedThreadResultText(NOT_A_TEAM));
        }
        const analysedRunIds = analysedRunIdsOf(turn);
        // Masked BEFORE any cut: a secret split across two pages matches in
        // neither, and the per-page pass would let both halves out.
        return this.noteThenJson(
          analyzedThreadResultText(
            read.query.view === 'history'
              ? historyAnswer(
                  maskedAnswer({
                    ...(await this.history.read(team.slug, {
                      analysedRunIds,
                      readerRunId: runId,
                    })),
                  }),
                  read.query,
                )
              : spendAnswer(
                  maskedAnswer({
                    ...(await this.history.spend(team.slug, {
                      analysedRunIds,
                    })),
                  }),
                  read.query,
                ),
          ),
        );
      }
      if (
        read.query.view === 'runs' &&
        read.query.section !== undefined &&
        turn.team
      ) {
        return this.noteThenJson(
          analyzedThreadResultText(
            otherRunsAnswer(
              maskedAnswer({
                team: turn.team.slug,
                otherRuns: await this.history.otherRuns(turn.team.slug, {
                  analysedRunIds: analysedRunIdsOf(turn),
                }),
              }),
              read.query,
            ),
          ),
        );
      }
      if (read.query.view !== 'team' && read.query.view !== 'instructions') {
        return this.noteThenJson(
          analyzedThreadResultText(
            await this.threads.read(
              turn,
              read.query,
              (slug) => this.history.versionIndex(slug),
              (slug) => this.history.population(slug),
              startedAt,
            ),
          ),
        );
      }
      const named = await this.threads.readSourceOf(turn, read.query.runId);
      if ('error' in named) {
        return this.noteThenJson(analyzedThreadResultText(named));
      }
      const team = await this.threads.analysedTeamOf(turn, named);
      if (team === null) {
        return this.noteThenJson(analyzedThreadResultText(NOT_A_TEAM));
      }
      if (read.query.view === 'instructions') {
        return this.noteThenJson(
          analyzedThreadResultText(
            instructionsAnswer(
              maskedAnswer(
                await this.teamText.read(
                  team.slug,
                  team.instructions,
                  team.snapshot,
                ),
              ),
              read.query,
            ),
          ),
        );
      }
      return this.noteThenJson(
        analyzedThreadResultText(
          pagedAnswer(
            // Masked BEFORE paging: a secret cut across two chunks matches
            // in neither, and the per-chunk pass would let both halves out.
            maskedAnswer(
              await this.teams.describe(
                team.slug,
                team.snapshot,
                team.instructions,
                team.baseSnapshot,
                {
                  snapshot: team.overlaySnapshot,
                  projectId: team.projectId ?? null,
                },
              ),
            ),
            read.query.offset ?? 0,
          ),
        ),
      );
    } catch (error) {
      if (error instanceof ReadTimeSpent) {
        return this.noteThenJson(analyzedThreadResultText(READ_TIME_SPENT));
      }
      // A failed read names database and file paths; the model is told a
      // fixed sentence, the rule `HostSinkBroker.deliver` states.
      this.logger.error(
        `run ${runId} could not read its analysed thread: ${error instanceof Error ? error.message : String(error)}`,
      );
      return this.failedInGeniro(
        `${this.name} failed internally — try a narrower read, or report what you have.`,
      );
    }
  }
}
