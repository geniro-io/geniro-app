import { machineIdOf } from '../chats/machine-places';
import { isWorkingFilterStatus, runRowStatus } from '../chats/run-status';
import type { DaemonApis } from '../daemon-api';

/**
 * How many threads a restart would cut off, by the Working count's own rule:
 * every chat, a team builder's, a project's and an analysis included, every
 * team run, and the command center's manager, which no list holds. A chat on
 * another machine goes on there without this Mac.
 */
export async function countWorkingThreads(apis: {
  chats: Pick<DaemonApis['chats'], 'listChats'>;
  teams: Pick<DaemonApis['teams'], 'listTeamRuns'>;
  commandCenter: Pick<DaemonApis['commandCenter'], 'readCommandCenterBoard'>;
}): Promise<number> {
  const [chats, teamRuns, { manager }] = await Promise.all([
    apis.chats.listChats({ includeSystem: 'true' }),
    apis.teams.listTeamRuns(),
    apis.commandCenter.readCommandCenterBoard(),
  ]);
  return [...chats, ...teamRuns, ...(manager === null ? [] : [manager])].filter(
    (run) =>
      machineIdOf(run.location) === null &&
      isWorkingFilterStatus(runRowStatus(run)),
  ).length;
}
