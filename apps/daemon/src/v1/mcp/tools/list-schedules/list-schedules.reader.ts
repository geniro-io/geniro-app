import type { ScheduleListOutcome } from '../../../schedules/services/schedule-proposals.service';
import { repeatSummary, runsAsSummary } from '../schedule-text';

function statusOf(enabled: boolean, pausedReason: string | null): string {
  if (enabled) {
    return 'on';
  }
  return pausedReason === 'failures'
    ? 'paused (switched itself off after failed runs)'
    : 'paused';
}

export function listSchedulesText(outcome: ScheduleListOutcome): string {
  if (outcome.status === 'refused') {
    return `Not listed — ${outcome.code}: ${outcome.message}.`;
  }
  if (outcome.schedules.length === 0) {
    return `No schedules in ${outcome.scope}.`;
  }
  const lines = outcome.schedules.map(({ schedule, projectName }) =>
    [
      `- ${schedule.id}: "${schedule.name}"`,
      `project ${projectName} (${schedule.projectId})`,
      `repeats ${repeatSummary(schedule.repeat)}`,
      `runs as ${runsAsSummary(schedule.target)}`,
      `approval ${schedule.target.approval ?? 'the default'}`,
      statusOf(schedule.enabled, schedule.pausedReason),
      `next run ${schedule.nextFireAt ?? 'none'}`,
      schedule.lastRun === null
        ? 'last run none yet'
        : `last run ${schedule.lastRun.state} at ${schedule.lastRun.at}`,
    ].join(' | '),
  );
  return `Schedules in ${outcome.scope}:\n${lines.join('\n')}`;
}
