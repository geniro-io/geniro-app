/** What a model reads about `list_agents`. */
export function listAgentsInstructions(): string {
  return (
    "The user's saved agents that can work here: each one's handle, name, what it does, what it runs on, whether you may call it and whether it is in this chat already. " +
    'Use it when the user names an agent, asks who there is, or gives work another agent may do better than you; then call one with call_agent by its handle. ' +
    'For the conversations you already have with agents use list_agent_threads, and for the teams in the library read_teams.'
  );
}
