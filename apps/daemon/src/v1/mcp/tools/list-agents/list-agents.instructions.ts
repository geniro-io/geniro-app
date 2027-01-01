/** What a model reads about `list_agents`; `startsThreads` for the chats that start threads and call nobody. */
export function listAgentsInstructions(startsThreads: boolean): string {
  return startsThreads
    ? "The user's saved agents you can give a thread to: each one's handle, name, what it does, what it runs on and where it lives. " +
        'Use it when the user names an agent or asks who there is, then start the thread worked by it: start_thread with its handle in `saved_agent`. ' +
        'An agent that lives in one project works in that project only. You never call an agent yourself, so `can_call` is always false here. ' +
        'For the teams in the library use read_teams.'
    : "The user's saved agents that can work here: each one's handle, name, what it does, what it runs on, whether you may call it and whether it is in this chat already. " +
        'Use it when the user names an agent, asks who there is, or gives work another agent may do better than you; then call one with call_agent by its handle. ' +
        'For the conversations you already have with agents use list_agent_threads, and for the teams in the library read_teams.';
}
