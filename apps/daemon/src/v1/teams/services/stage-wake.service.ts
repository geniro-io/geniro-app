import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { BadRequestException, ConflictException } from '@packages/common';

import type { HostRowWire, StageProgress } from '../../agents/chat.types';
import { AgentEventBus } from '../../agents/services/agent-events.bus';
import { HostWakeBus } from '../../agents/services/host-wake.bus';
import { STAGE_REMINDER_ROW } from '../../agents/utils/thread-answer';
import type { StageMoveRequest } from '../teams.types';
import { callerKey } from '../utils/caller-key';
import { userMoveWake } from '../utils/stage-text';
import { StageService } from './stage.service';
import { TeamExecutorService } from './team-executor.service';

const ANSWER_STANDS =
  'What you already told the user stands on this thread\'s card: do not repeat it or point back to it. When the stage is done, move it and end with one short line, which you do not mark as the answer; when it cannot move, say what blocks it or what you need from the user. Only when this turn itself gives the user an answer they have not had yet, mark it: record_outcome({answer: "final"}) as your last tool call, then the whole answer in one message.';

export interface UserStageMove {
  progress: StageProgress;
  woke: boolean;
  hasLead: boolean;
}

@Injectable()
export class StageWakeService implements OnModuleInit {
  private readonly logger = new Logger(StageWakeService.name);

  constructor(
    private readonly stages: StageService,
    private readonly executor: TeamExecutorService,
    private readonly wakes: HostWakeBus,
    private readonly bus: AgentEventBus,
  ) {}

  onModuleInit(): void {
    this.executor.onRunSettledCompleted((runId) => {
      void this.nudgeIfStalled(runId).catch((err: unknown) => {
        this.logger.warn(
          `run ${runId}: could not check its stages: ${err instanceof Error ? err.message : String(err)}`,
        );
      });
    });
  }

  async nudgeIfStalled(runId: string): Promise<void> {
    const loaded = await this.stages.current(runId);
    if (loaded === null || loaded.progress.current === null) {
      return;
    }
    if (await this.stages.isWaiting(runId)) {
      return;
    }
    const { progress, stages } = loaded;
    const stage = stages.find((s) => s.id === progress.current);
    if (stage === undefined) {
      return;
    }
    const interruptedAt = await this.stages.interruptedAt(runId);
    const here = (await this.stages.notesOf(runId)).filter(
      (note) =>
        note.stageId === stage.id &&
        note.rev === progress.rev &&
        note.seq > interruptedAt,
    );
    if (here.some((note) => note.action === 'stalled')) {
      return;
    }
    const nudge = here.find((note) => note.action === 'nudge');
    const nudged = nudge !== undefined;
    const leadId = await this.executor.currentLead(runId);
    if (
      nudge !== undefined &&
      leadId !== null &&
      (await this.stages.spokeSince(runId, leadId, nudge.seq))
    ) {
      return;
    }
    if (leadId !== null && !nudged) {
      const text = `Stage ${stage.title} is still open: finish it with move_stage, skip it with a reason, or say what blocks it.`;
      if (
        !(await this.stages.note(runId, 'nudge', stage, progress.rev, text))
      ) {
        return;
      }
      const generation = this.stages.generation(runId);
      await this.wakeLead(
        runId,
        leadId,
        `stage:${runId}:nudge:${progress.rev}`,
        `[geniro] ${text}\n${stageBriefLine(stage)}\n${ANSWER_STANDS}`,
        STAGE_REMINDER_ROW,
        () =>
          this.stages.generation(runId) !== generation ||
          this.stages.cached(runId)?.progress.rev !== progress.rev,
      );
      return;
    }
    const text = nudged
      ? `Stage ${stage.title} is still open: the lead was reminded and stopped without moving it or saying what blocks it. Move the stage yourself, or write to the lead.`
      : `Stage ${stage.title} is still open and no agent is working on it. Move the stage yourself, or write to the team.`;
    if (
      !(await this.stages.note(runId, 'stalled', stage, progress.rev, text))
    ) {
      return;
    }
    this.bus.publishRunStatus({ runId, status: null, notify: text });
  }

  async userMove(
    runId: string,
    request: StageMoveRequest,
    via: 'desktop' | 'remote',
    expectedRev: number,
  ): Promise<UserStageMove> {
    const result = await this.stages.move(
      runId,
      request,
      { kind: 'user', via },
      { expectedRev },
    );
    if (!result.ok) {
      if (
        result.code === 'STAGE_PROGRESS_CHANGED' ||
        result.code === 'RUN_ARCHIVED'
      ) {
        throw new ConflictException(result.code, result.message);
      }
      throw new BadRequestException(result.code, result.message);
    }
    const woke = await this.wakeLead(
      runId,
      result.lead,
      `stage:${runId}:${result.payload.rev}`,
      userMoveWake(
        result.stages,
        result.team.members,
        {
          action: request.action,
          stageId: result.payload.stageId,
          ...(result.payload.next !== undefined
            ? { next: result.payload.next }
            : {}),
          text: result.payload.text,
        },
        result.progress,
        result.resets,
      ),
      'Woke the lead with your reason',
    );
    return {
      progress: result.progress,
      woke,
      hasLead: result.lead !== null,
    };
  }

  /**
   * With `onDropped` the prompt is never owed as a note: it is told when no turn
   * takes it, and a pass that cannot start throws why.
   */
  async wakeLead(
    runId: string,
    lead: string | null,
    key: string,
    prompt: string,
    rowMessage: string,
    withdrawn?: () => boolean,
    onStarted?: () => void,
    onDropped?: (reason?: string) => void,
  ): Promise<boolean> {
    if (lead === null) {
      onStarted?.();
      return false;
    }
    const reachable = this.executor.canWake(runId);
    const opening = { severity: 'info', message: rowMessage };
    if (
      !reachable &&
      (onDropped === undefined
        ? await this.executor.continueAsHost(runId, lead, prompt, opening)
        : await this.executor.continueThroughLead(
            runId,
            lead,
            prompt,
            opening,
            {
              onStarted: () => onStarted?.(),
              onNotStarted: onDropped,
            },
          ))
    ) {
      if (onDropped === undefined) {
        onStarted?.();
      }
      return true;
    }
    const row: HostRowWire = {
      severity: 'info',
      message: rowMessage,
      woke: true,
    };
    this.wakes.publish({
      key,
      owner: {
        runId,
        memberId: lead,
        conversationId: null,
        caller: callerKey(lead, null),
        target: 'team',
      },
      prompt,
      row,
      note: onDropped === undefined ? prompt : null,
      onDelivered: () => undefined,
      ...(withdrawn !== undefined ? { withdrawn } : {}),
      ...(onStarted !== undefined ? { onStarted } : {}),
      ...(onDropped !== undefined ? { onDropped } : {}),
    });
    return reachable;
  }
}

function stageBriefLine(stage: { goal: string }): string {
  return `Goal: ${stage.goal.trim()}`;
}
