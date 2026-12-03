import { signInsNeededText } from './use-cli-attention';

export interface SettingsWaitingInput {
  cliUpdatesAvailable: number;
  cliSignInsNeeded: number;
  memoryWaiting: number | null;
}

export interface SettingsWaiting {
  agents: number;
  memory: number;
  total: number;
}

export interface SettingsWaitingTitles {
  agents: string;
  memory: string;
  /** Every line that has something waiting, for the rail's announcement. */
  total: string;
}

export function settingsWaitingCounts(
  input: SettingsWaitingInput,
): SettingsWaiting {
  const agents = input.cliUpdatesAvailable + input.cliSignInsNeeded;
  const memory = input.memoryWaiting ?? 0;
  return { agents, memory, total: agents + memory };
}

export function settingsWaitingTitles(
  input: SettingsWaitingInput,
): SettingsWaitingTitles {
  const memory = input.memoryWaiting ?? 0;
  const agents = [
    input.cliUpdatesAvailable > 0
      ? `${input.cliUpdatesAvailable} agent ${input.cliUpdatesAvailable === 1 ? 'update' : 'updates'} available`
      : null,
    input.cliSignInsNeeded > 0
      ? signInsNeededText(input.cliSignInsNeeded)
      : null,
  ]
    .filter((line) => line !== null)
    .join(' · ');
  const memoryTitle = `${memory} waiting for your review`;
  return {
    agents,
    memory: memoryTitle,
    total: [agents, memory > 0 ? memoryTitle : '']
      .filter((line) => line !== '')
      .join(' · '),
  };
}
