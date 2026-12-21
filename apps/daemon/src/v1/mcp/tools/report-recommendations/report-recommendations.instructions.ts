import {
  HOST_ANALYZED_THREAD_TOOL,
  HOST_RECOMMENDATION_MARKS_TOOL,
  MAX_RECOMMENDATIONS_PER_TARGET,
} from '../../../agents/chat.types';

/** What a model reads about `report_recommendations`. */
export function reportRecommendationsInstructions(
  memory: boolean,
  knowledge = false,
): string {
  return (
    "Post the analysis's recommendations as a card the user ticks and applies. " +
    `Use it when you have finished analysing the thread with ${HOST_ANALYZED_THREAD_TOOL}: call it ONCE with every recommendation, and do not also list them in your reply — the user sees the card. A refusal names every problem at once and keeps the card: send only \`patch\` with what fixes them; a refused patch changes nothing, so the next one carries every fix (entries named by id, member or title, the fields sent replacing theirs; \`remove\` takes entries off), never the whole card again. Every check runs again on the result; a kept card is gone once a card is recorded or the next turn starts. ` +
    `Each item needs evidence: seqs that exist in the analysed thread, each with a verbatim quote — in a team analysis, each also naming the \`runId\` it is from, a run you read in this turn when it is outside the sample. A team item carries its exact \`edits\` instead of \`change\`: each is tried on the library's copy of the team before the card is recorded, and Apply writes them as they are. A finding in the team's own instruction text (\`finding\`) names in \`sources\` every field it is read in, quoted word for word from view="instructions"; with \`evidence\` [] it claims no minutes or dollars. A contradiction carries \`options\` instead of \`edits\`, and the user picks one on the card. What \`edits\` write is English whatever language you reply in; titles, reasons, options and consequences are in the user's language. Every change you would propose goes on the card — an unsure one with a low confidence, never only in your reply. At most ${MAX_RECOMMENDATIONS_PER_TARGET} items per target; an empty list means the thread leaves nothing to change. ` +
    "Each item's `impact` estimates what it changes per run — minutes and dollars saved (negative when it adds; dollars null when the runs report no cost) — and its `outcome`: the figure it moves, from what to what. `hotspots` say where the time and money went, costliest first, why, and which items address each; in a team analysis name the hotspot's member so the card draws that agent's measured figures beside it. The card itself shows the figures geniro measured over the analysed runs and projects them with the items the user ticks, so the call carries no totals of its own. " +
    `Ids are W-1, W-2… for team items (team threads and team analyses only), R-1, R-2… for repo items, U-1, U-2… for a user's own instruction file the read lists under \`userInstructions\`${memory ? ", M-1, M-2… for geniro's shared memory (kind add, update or forget)" : ''}${knowledge ? ', K-1, K-2… for a knowledge document (kind add, update or retire; `document` names its place and, for an existing one, its handle and rev; `change` is its whole text; `movesWith` names the other side of a move)' : ''}, X-1, X-2… for a change to code beyond instructions and checks — in another repository, a tool the runs use or Geniro itself (\`location\` is the folder of the local project that holds it, as list_projects names it; applying it files a card on that project's board for a separate run there) and P-1, P-2… for the instructions of the project the analysed runs belong to (\`location\` is its projectId from view="project"; instructions only, never its description). ` +
    'Each item names its territory — process (how the agents work) or domain (what the work itself needs to know) — and keeps to it; split an item that needs both into two. ' +
    "In a team thread or team analysis, `members` assesses each member of the team that took a turn in the analysed runs: usefulness and quality, each 1–5 with cited rows (null when the runs give too little to judge), a summary with the figures behind them, and a verdict — keep, tune (role or instructions), reconfigure (model, effort or tools), replace or remove — whose W-, O- or P- items on this card carry it out (none for keep). The card draws the marks beside each member's measured figures, and the next analysis reads them back. A plain chat has no members: leave it out. " +
    'A team analysis also sends `instructionReview`, always: what the review of the team’s instruction text compared and found, or that nothing needs changing. ' +
    `Do NOT use it for code-review defects. Do not apply anything until the user presses Apply; afterwards record what happened with ${HOST_RECOMMENDATION_MARKS_TOOL}. ` +
    "The result is a short receipt naming the card's seq."
  );
}
