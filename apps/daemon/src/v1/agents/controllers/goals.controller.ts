import { Body, Controller, Get, Param, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@packages/common';
import { ZodResponse } from 'nestjs-zod';

import {
  GOAL_CHECK_TIMEOUT_DEFAULT_MINUTES,
  type GoalCheckDraft,
  type GoalsWriteOutcome,
  type RunGoalCheck,
  type RunGoalCheckInput,
  type RunGoalCheckOutput,
  type RunGoalsWire,
} from '../chat.types';
import {
  CloseRunGoalDto,
  CreateRunGoalDto,
  EditRunGoalDto,
  RunGoalCheckOutputDto,
  RunGoalCheckRunDto,
  RunGoalsDto,
} from '../dto/chat.dto';
import { GoalCheckService } from '../services/goal-check.service';
import { GoalEvidenceService } from '../services/goal-evidence.service';
import { GoalProofService } from '../services/goal-proof.service';
import { GoalsService } from '../services/goals.service';

/**
 * The user's own hand on a run's goals: list, add, edit, close and reopen, and
 * the check that proves one: set, run, stop, read what it printed, or confirm
 * what was shown. Open to paired devices, like the rest of a chat. Every write
 * is the user's.
 */
@Controller('v1/chats/:runId/goals')
@ApiTags('chats')
@ApiBearerAuth()
export class GoalsController {
  constructor(
    private readonly goals: GoalsService,
    private readonly checks: GoalCheckService,
    private readonly proofs: GoalProofService,
    private readonly evidence: GoalEvidenceService,
  ) {}

  @Get()
  @ApiOperation({ operationId: 'listRunGoals' })
  @ZodResponse({ status: 200, type: RunGoalsDto })
  async list(@Param('runId') runId: string): Promise<RunGoalsWire> {
    const goals = await this.goals.list(runId);
    if (goals === null) {
      throw new NotFoundException('RUN_NOT_FOUND', `no run ${runId}`);
    }
    // Announced on `run_status` when the code moved on: a stamp may take seconds.
    void this.proofs.refresh(runId);
    return { goals };
  }

  @Post()
  @ApiOperation({ operationId: 'addRunGoal' })
  @ZodResponse({ status: 201, type: RunGoalsDto })
  async add(
    @Param('runId') runId: string,
    @Body() body: CreateRunGoalDto,
  ): Promise<RunGoalsWire> {
    const { text, check } = body;
    return goalsOrThrow(
      await this.goals.add(runId, { kind: 'user' }, [
        {
          text,
          source: 'user',
          ...(check === undefined
            ? {}
            : { check: await this.checkOf(runId, check, undefined) }),
        },
      ]),
    );
  }

  @Patch(':goalId')
  @ApiOperation({ operationId: 'editRunGoal' })
  @ZodResponse({ status: 200, type: RunGoalsDto })
  async edit(
    @Param('runId') runId: string,
    @Param('goalId') goalId: string,
    @Body() body: EditRunGoalDto,
  ): Promise<RunGoalsWire> {
    const { text, check } = body;
    if (text === undefined && check === undefined) {
      throw new BadRequestException('EMPTY_TEXT', 'nothing to change');
    }
    const standing = (await this.goals.list(runId))?.find(
      (goal) => goal.id === goalId,
    )?.check;
    const outcome = goalsOrThrow(
      await this.goals.update(runId, { kind: 'user' }, goalId, {
        ...(text === undefined ? {} : { text }),
        ...(check === undefined
          ? {}
          : {
              check:
                check === null
                  ? null
                  : await this.checkOf(runId, check, standing),
            }),
      }),
    );
    if (standing?.neverStale === true && check?.neverStale === false) {
      void this.proofs.refresh(runId);
    }
    return outcome;
  }

  @Get(':goalId/check/output')
  @ApiOperation({ operationId: 'readRunGoalCheckOutput' })
  @ZodResponse({ status: 200, type: RunGoalCheckOutputDto })
  async output(
    @Param('runId') runId: string,
    @Param('goalId') goalId: string,
  ): Promise<RunGoalCheckOutput> {
    const output = await this.goals.checkOutput(runId, goalId);
    if (output === null) {
      throw new NotFoundException(
        'GOAL_NO_CHECK',
        `${goalId} has no check in this run`,
      );
    }
    return output;
  }

  @Post(':goalId/check/run')
  @ApiOperation({ operationId: 'runGoalCheck' })
  @ZodResponse({ status: 201, type: RunGoalsDto })
  async runCheck(
    @Param('runId') runId: string,
    @Param('goalId') goalId: string,
    @Body() body: RunGoalCheckRunDto,
  ): Promise<RunGoalsWire> {
    const outcome = await this.checks.runForUser(runId, goalId, body);
    return outcome.status === 'unchanged'
      ? { goals: outcome.goals }
      : goalsOrThrow(outcome);
  }

  @Post(':goalId/check/stop')
  @ApiOperation({ operationId: 'stopGoalCheck' })
  @ZodResponse({ status: 201, type: RunGoalsDto })
  async stopCheck(
    @Param('runId') runId: string,
    @Param('goalId') goalId: string,
  ): Promise<RunGoalsWire> {
    await this.checks.stopCheck(runId, goalId);
    const goals = await this.goals.list(runId);
    if (goals === null) {
      throw new NotFoundException('RUN_NOT_FOUND', `no run ${runId}`);
    }
    return { goals };
  }

  /** The user's own check: allowed by being typed here, in the folder it had or the chat's own. */
  private async checkOf(
    runId: string,
    asked: RunGoalCheckInput,
    standing: RunGoalCheck | undefined,
  ): Promise<GoalCheckDraft> {
    const { kind = 'command', command = '' } = asked;
    if (kind !== 'command') {
      const drafted = await this.checks.userCheck(
        runId,
        kind,
        asked.folder ??
          (standing?.kind === kind && standing.folder !== ''
            ? standing.folder
            : undefined),
      );
      if ('reason' in drafted) {
        throw new BadRequestException('GOAL_CHECK_FOLDER', drafted.reason);
      }
      return drafted;
    }
    const same = standing?.command === command ? standing : undefined;
    const resolved =
      asked.folder === undefined && same !== undefined
        ? { folder: same.folder }
        : await this.checks.resolveFolder(runId, asked.folder);
    if ('reason' in resolved) {
      throw new BadRequestException('GOAL_CHECK_FOLDER', resolved.reason);
    }
    return {
      command,
      folder: resolved.folder,
      timeoutMinutes:
        asked.timeoutMinutes ??
        same?.timeoutMinutes ??
        GOAL_CHECK_TIMEOUT_DEFAULT_MINUTES,
      approved: true,
      ...(asked.neverStale === undefined
        ? {}
        : { neverStale: asked.neverStale }),
    };
  }

  @Post(':goalId/close')
  @ApiOperation({ operationId: 'closeRunGoal' })
  @ZodResponse({ status: 201, type: RunGoalsDto })
  async close(
    @Param('runId') runId: string,
    @Param('goalId') goalId: string,
    @Body() body: CloseRunGoalDto,
  ): Promise<RunGoalsWire> {
    const outcome = goalsOrThrow(
      await this.goals.close(
        runId,
        { kind: 'user' },
        goalId,
        body.status,
        body.evidence,
        body.shown ?? null,
      ),
    );
    if (body.status === 'achieved') {
      void this.evidence.confirmed(
        runId,
        outcome.goals.find((goal) => goal.id === goalId),
      );
    }
    return outcome;
  }

  @Post(':goalId/reopen')
  @ApiOperation({ operationId: 'reopenRunGoal' })
  @ZodResponse({ status: 201, type: RunGoalsDto })
  async reopen(
    @Param('runId') runId: string,
    @Param('goalId') goalId: string,
  ): Promise<RunGoalsWire> {
    return goalsOrThrow(
      await this.goals.reopen(runId, { kind: 'user' }, goalId),
    );
  }
}

function goalsOrThrow(outcome: GoalsWriteOutcome): RunGoalsWire {
  if (outcome.status === 'ok') {
    return { goals: outcome.goals };
  }
  if (outcome.status === 'unchanged') {
    throw new ConflictException('GOAL_CLOSED', outcome.reason);
  }
  switch (outcome.code) {
    case 'RUN_NOT_FOUND':
    case 'GOAL_NOT_FOUND':
    case 'GOAL_NO_CHECK':
      throw new NotFoundException(outcome.code, outcome.reason);
    case 'GOAL_CLOSED':
    case 'GOAL_OPEN':
    case 'GOAL_CHECK_CHANGED':
    case 'GOAL_SHOWN_CHANGED':
      throw new ConflictException(outcome.code, outcome.reason);
    default:
      throw new BadRequestException(outcome.code, outcome.reason);
  }
}
