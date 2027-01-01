### Improved

- Agents waste fewer turns on small slips when they call Geniro's tools: an obvious other name for an argument is accepted, an over-long wait is shortened to the longest allowed, a call to a teammate without a title takes one from its message, and finishing a stage without naming it finishes the current one
- When an agent's text is too long, the refusal now says how many characters it has and how many to cut
- An agent reads a knowledge document when it names it by its exact title
- An agent whose question is too long is told to publish the long part as an artifact and ask a short question about it

### Fixed

- An analysis whose recommendations card was refused no longer has half of a refused fix stuck on the card, and a refusal lists every problem at once

### Internal

- `pnpm full-check` lints without fixing, the same way CI does
