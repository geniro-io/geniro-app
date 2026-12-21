import { useContext } from 'react';

import { CLI_KINDS } from '../../shared/contracts';
import { AgentIdentityContext, agentShortName } from '../agent-identity';
import type { DaemonApis } from '../daemon-api';
import { useModelDisplayName } from './use-model-display-name';

/** "CLI · model" in a line of words: the CLI's short name, then the model as the composer's model menu names it. */
export function useSeatWords(
  agentsApi: DaemonApis['agents'] | null,
  agent: string | null,
  model: string | null,
): string {
  const identities = useContext(AgentIdentityContext);
  const kind = CLI_KINDS.find((one) => one === agent) ?? null;
  const modelName = useModelDisplayName(agentsApi, kind, model);
  return [agent === null ? null : agentShortName(identities, agent), modelName]
    .filter((part): part is string => part !== null && part !== '')
    .join(' · ');
}
