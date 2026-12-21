import { useContext } from 'react';

import { CLI_KINDS } from '../../shared/contracts';
import { agentDisplayName, AgentIdentityContext } from '../agent-identity';
import type { DaemonApis } from '../daemon-api';
import { modelDisplayName } from './model-options';
import { useAgentModels } from './use-agent-models';

/** "CLI · model" as the team page names them: the CLI's display name, then the model's label from that CLI's own listing. */
export function useSeatWords(
  agentsApi: DaemonApis['agents'] | null,
  agent: string | null,
  model: string | null,
): string {
  const identities = useContext(AgentIdentityContext);
  const kind = CLI_KINDS.find((one) => one === agent) ?? null;
  const { models } = useAgentModels(agentsApi, kind);
  return [
    agent === null ? null : agentDisplayName(identities, agent),
    model === null ? null : modelDisplayName(models, model),
  ]
    .filter((part): part is string => part !== null && part !== '')
    .join(' · ');
}
