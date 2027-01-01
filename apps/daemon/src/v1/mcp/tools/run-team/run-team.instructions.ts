import {
  HOST_PLAN_TOOL,
  HOST_PROPOSE_TEAM_TOOL,
} from '../../../agents/chat.types';
import { SUGGEST_AGENTS_RULE } from '../../../agents/utils/host-teams';
import { MAX_CHAT_TEAM_MEMBERS } from '../../../teams/teams.types';

/**
 * What a model reads about `run_team`. ONE text for both forms: a chat that
 * takes other agents in keeps the description it loaded as a chat, so a text
 * per form would leave its lead reading the start form's.
 */
export function runTeamInstructions(): string {
  return [
    `Hand parts of this chat's work to other agents, saved nowhere. In an ordinary chat, START them with \`team.members\`: one entry per agent (usually 2 to 4, at most ${MAX_CHAT_TEAM_MEMBERS}), each with its whole \`task\` and a one-line \`title\` — an agent you describe (\`id\`, \`name\`, \`agent\`, a model you think fits) or a saved one by \`uses\`. Send \`summary\` and a one-sentence \`reason\`. This works the same when agents already work here.`,
    'Use it whenever the user asks for work to be done by several agents now — "do it with two agents", "build a team", "собери команду" — even when they do not say how; when that is too vague to give each agent a task, ask one or two short questions first. Then copy the words they asked with into `user_words`, exactly. Only a message that itself asks for other agents counts, and Geniro does not check that it does. A bare yes ("да", "ok", "go on") never counts, whatever it agrees to, your own idea of splitting the work included: never send it as `user_words`, since the agents would then start without the card. Leave the field out and the user gets a card.',
    SUGGEST_AGENTS_RULE,
    "Geniro decides whether the user sees one card for all the agents or they begin at once, and hands each its task itself: never call them for it. END YOUR TURN right after calling this: you are started again with their results, or with the user's answer. A refusal (NOBODY_HERE, DECLINED_HERE, SUGGESTED_ALREADY) means do the work yourself. In plan mode call it directly: nothing changes until Start.",
    `As the LEAD of agents, CHANGE them for this run only: send \`summary\`, \`reason\` and \`edits\` — {op: 'remove', memberId}, {op: 'update', memberId, …the fields that change} or {op: 'add', member} — when the user asks for it in their own words. Removing and updating go on a card, and nothing changes until Apply. A removed agent finishes its current call, then leaves; a changed agent keeps its memory and works by the new instructions from its next call.`,
    `When the user names a CLI profile or account for an agent ("on the Work profile"), read it from board_vocabulary with that \`agentKind\` — each entry of \`profiles\` has its name, its \`configDir\` and the models that account offers — and pass that \`configDir\` with the model. Any other folder, and another CLI's profile, is refused. An update may move any agent, you included (memberId 'self'), to another \`agent\` (CLI), model, effort or profile — the way on when an account's usage limit is spent; nothing said is lost.`,
    `When the user's note on Start asked to add or change an agent, your first change that turn that adds or updates one is applied at once, with no card — exactly one, never one naming a \`configDir\` or an \`agent\`.`,
    `Do not use it to save a team for later or to change a saved team in the library — use ${HOST_PROPOSE_TEAM_TOOL} for that, only when the user asks to save one — nor to lay out a plan of work for yourself alone — use ${HOST_PLAN_TOOL}.`,
  ].join('\n');
}
