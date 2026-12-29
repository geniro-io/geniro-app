### Fixed

- **Team results** (it was Statistics): the context a new agent session starts with is read from its first request; it showed a later one, several times too large, and sessions recorded that way are left out, while Claude's own breakdown of them stays
- **Agent tools:** agents see which values Geniro accepts for goals, team notes, stage moves and outcomes before they call, so fewer of their calls are refused
