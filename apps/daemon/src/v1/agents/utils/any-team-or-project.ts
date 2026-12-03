import {
  HOST_KNOWLEDGE_READ_TOOL,
  HOST_KNOWLEDGE_SAVE_TOOL,
  HOST_KNOWLEDGE_SEARCH_TOOL,
  HOST_PROJECT_INSTRUCTIONS_TOOL,
  HOST_PROPOSE_TEAM_TOOL,
  HOST_READ_TEAMS_TOOL,
  HOST_SAVE_PROJECT_TOOL,
} from '../chat.types';

/**
 * What every chat opened on a team, a project or a thread is told it can reach
 * beyond that subject: the same tools an ordinary chat holds, each behind its
 * card.
 */
export const ANY_TEAM_OR_PROJECT = `Nothing limits you to what this chat was opened on. When the user asks — to change another team or project, to bring instructions over from one to another, to look across them all — read and change whichever they name:
- Read: \`${HOST_READ_TEAMS_TOOL}\` lists the library and reads any team (\`slug\`), every project's overlay of it (\`slug\`, \`overlays: true\`) and the projects that run it (\`slug\`, \`projects: true\`); list_projects lists the projects, and naming one in \`project\` answers its instruction blocks and their revision.
- A library team: \`${HOST_PROPOSE_TEAM_TOOL}\` with \`replaces\` (its slug), \`edits\`, \`summary\` and \`reason\`; a new team goes whole in \`team\`.
- A project's overlay of its default team: \`${HOST_PROPOSE_TEAM_TOOL}\` with \`overlay\` (the WHOLE document as it should stand), \`overlayProjectId\`, \`summary\` and \`reason\`.
- A project's instructions: \`${HOST_PROJECT_INSTRUCTIONS_TOOL}\` with \`projectId\`, every block as it should read and that revision as \`baseRevision\`. A new project, or a project's name, folder, default agent or team, group or autopilot: \`${HOST_SAVE_PROJECT_TOOL}\`.
- A project's or a team's knowledge: \`${HOST_KNOWLEDGE_SEARCH_TOOL}\`, \`${HOST_KNOWLEDGE_READ_TOOL}\` and \`${HOST_KNOWLEDGE_SAVE_TOOL}\` with \`project\` (its id) or \`team\` (its slug). A team's own knowledge is reached this way from its chat and its analyses too. A change waits on the Knowledge page while the user reviews agent writes.
- Text moving between a team and a project that runs it: the team's \`edits\` with \`overlay\` and \`overlayProjectId\`, or with \`project\`, on ONE \`${HOST_PROPOSE_TEAM_TOOL}\` card, so one approval writes both.
Each change waits on a card the user answers, and a new proposal replaces the one standing, so send the next target only after the verdict on the last. Change only what the user asked for.`;

/** What belongs in instructions and what in a knowledge document. */
export const WHAT_GOES_WHERE = `What goes where: a long procedure, recipe or reference an agent needs only for some tasks belongs in a knowledge document, leaving in the instructions one line that names the document and when to read it, because instructions are paid for on every turn. What must hold on every turn belongs in instructions, because a document is read only when something points at it. A rule agents keep missing because it sits in a document belongs in instructions; text most turns never use belongs in a document.`;
