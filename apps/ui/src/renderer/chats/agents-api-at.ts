import type { DaemonApis } from '../daemon-api';

type AgentsApi = DaemonApis['agents'];
type PlacedQuestions = Pick<
  AgentsApi,
  | 'listAgentVocabulary'
  | 'listAgentSkills'
  | 'listAgentMcpServers'
  | 'setAgentMcpServerEnabled'
>;

const placed = new WeakMap<AgentsApi, Map<string, AgentsApi>>();

/**
 * The agents client whose questions about a CLI (its models and their
 * settings, its skills, its MCP servers) are answered by the machine at
 * `location`, and whose switches of those servers are made there. The same client for the same place, since answers are held per
 * client.
 */
export function agentsApiAt(api: AgentsApi, location: string | null): AgentsApi;
export function agentsApiAt(
  api: AgentsApi | null,
  location: string | null,
): AgentsApi | null;
export function agentsApiAt(
  api: AgentsApi | null,
  location: string | null,
): AgentsApi | null {
  if (api === null || location === null) {
    return api;
  }
  const byPlace = placed.get(api) ?? new Map<string, AgentsApi>();
  placed.set(api, byPlace);
  const known = byPlace.get(location);
  if (known !== undefined) {
    return known;
  }
  const asked: PlacedQuestions = {
    listAgentVocabulary: (question, init) =>
      api.listAgentVocabulary({ ...question, location }, init),
    listAgentSkills: (question, init) =>
      api.listAgentSkills({ ...question, location }, init),
    listAgentMcpServers: (question, init) =>
      api.listAgentMcpServers({ ...question, location }, init),
    setAgentMcpServerEnabled: (change, init) =>
      api.setAgentMcpServerEnabled({ ...change, location }, init),
  };
  const there = Object.assign(Object.create(api) as AgentsApi, asked);
  byPlace.set(location, there);
  return there;
}
