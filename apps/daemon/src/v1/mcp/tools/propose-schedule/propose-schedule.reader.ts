import type {
  ScheduleProposalCard,
  ScheduleProposalOutcome,
  ScheduleProposalRequest,
} from '../../../schedules/services/schedule-proposals.service';
import type { ToolArgs } from '../../mcp.types';
import { repeatSummary } from '../schedule-text';
import { readToolArgs } from '../tool-args';
import { ProposeScheduleArgsSchema } from './propose-schedule.schema';

export function readProposeScheduleArgs(
  args: Record<string, unknown>,
): ToolArgs<ScheduleProposalRequest> {
  return readToolArgs(ProposeScheduleArgsSchema, args);
}

function whatTheCardAsks(card: ScheduleProposalCard): string {
  const { name, repeat } = card.proposed;
  switch (card.action) {
    case 'create':
      return `a new schedule "${name}" in ${card.projectName}, running ${repeatSummary(repeat)}`;
    case 'update':
      return `a change to the schedule "${card.before?.name ?? name}" (${card.scheduleId}), running ${repeatSummary(repeat)} afterwards`;
    case 'pause':
      return `pausing the schedule "${name}" (${card.scheduleId})`;
    case 'resume':
      return `switching the schedule "${name}" (${card.scheduleId}) on again`;
    case 'delete':
      return `deleting the schedule "${name}" (${card.scheduleId})`;
    case 'run_now':
      return `running the schedule "${name}" (${card.scheduleId}) now`;
  }
}

export function proposeScheduleResultText(
  outcome: ScheduleProposalOutcome,
): string {
  if (outcome.status === 'refused') {
    return `Not proposed — ${outcome.code}: ${outcome.message}. No card was shown.`;
  }
  return `Shown to the user on a card: ${whatTheCardAsks(outcome.proposal)}. Nothing changes until they approve. End your turn now — their verdict arrives as your next message.`;
}
