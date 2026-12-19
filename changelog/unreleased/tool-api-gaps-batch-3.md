### Improved

- A team card from the **Run a team** tool names the profile every agent runs on, the default one included, also on a change that only switches an agent's model
- Agents flag a problem with instructions by whose they say they are (yours, the team's, the project's, the repository's, Geniro's or the knowledge store's), so an analysis stops blaming your own instruction file for a team or project rule from the category alone; the flag's row in the thread names that source too and marks its reference as the agent's own, unchecked claim

### Fixed

- Agents that collect the results of several calls one by one are no longer shown a run of errors for results they already took
- A tool call refused for its arguments shows which argument is wrong in the thread's rows for flags, memory, knowledge and browser calls, not a lone bracket, and on a phone a refused memory or knowledge save wraps so its reason can be read in full
- The keyboard focus ring on a saved memory or knowledge row in a thread is drawn whole instead of being cut off at the row's edge, and a long memory title now ends in an ellipsis like a knowledge title
