import { Document } from 'yaml';

import {
  HOST_ANSWER_QUESTION_TOOL,
  HOST_PROJECT_INSTRUCTIONS_TOOL,
  HOST_PROPOSE_TEAM_TOOL,
  HOST_READ_COMMAND_CENTER_TOOL,
  HOST_READ_TEAMS_TOOL,
  HOST_START_THREAD_TOOL,
  HOST_TELL_THREADS_TOOL,
} from '../../agents/chat.types';
import {
  ANY_TEAM_OR_PROJECT,
  WHAT_GOES_WHERE,
} from '../../agents/utils/any-team-or-project';
import {
  PROJECT_INSTRUCTIONS_MAX,
  type ProjectInstructionBlock,
} from '../../projects/projects.types';
import { instructionsLength } from '../../projects/utils/project-instruction-blocks';
import type { Team, TeamAgentPoolMember, TeamMember } from '../teams.types';
import { redactConfigDirs, redactOverlaySource } from './config-dir-redaction';
import { OVERLAY_FORMAT } from './team-chat-instructions';

/** The project a project chat changes, as it stands when a turn begins. */
export interface ProjectChatProjectRef {
  id: string;
  name: string;
  folder: string;
  description: string | null;
  blocks: readonly ProjectInstructionBlock[];
  revision: number;
}

/** Who the project's runs start with: a team and what this project's own version of it changes, a saved agent, or nobody yet. */
export type ProjectChatTarget =
  | {
      kind: 'team';
      slug: string;
      /** The team every project shares. */
      team: Team;
      /** The project's own team based on it, and what that one changes, as YAML; null while it has none. */
      own: { name: string; overlayYaml: string } | null;
    }
  | { kind: 'nobody' }
  | { kind: 'saved-agent'; id: string; name: string };

const MODEL_FIELDS = [
  'agent',
  'approval',
  'model',
  'effort',
  'contextWindow',
  'modelParameters',
  'autoCompactPercent',
  'configDir',
] as const satisfies readonly (keyof TeamMember & keyof TeamAgentPoolMember)[];

function modelGroupOf(
  member: TeamMember | TeamAgentPoolMember,
): Record<string, unknown> {
  return Object.fromEntries(
    MODEL_FIELDS.flatMap((field) =>
      member[field] === undefined ? [] : [[field, member[field]]],
    ),
  );
}

/** Each member's id, name, Model group, MCP switches and pool, as the shared team holds them. */
function membersYaml(team: Team): string {
  return new Document(
    team.members.map((member) => ({
      id: member.id,
      name: member.name,
      ...modelGroupOf(member),
      ...(member.mcpDisabled === undefined
        ? {}
        : { mcpDisabled: member.mcpDisabled }),
      ...(member.mcpAllowed === undefined
        ? {}
        : { mcpAllowed: member.mcpAllowed }),
      ...(member.mcpRegistryDisabled === undefined
        ? {}
        : { mcpRegistryDisabled: member.mcpRegistryDisabled }),
      ...(member.mcpByAccount === undefined
        ? {}
        : { mcpByAccount: member.mcpByAccount }),
      ...(member.pool === undefined
        ? {}
        : { pool: member.pool.map(modelGroupOf) }),
    })),
  )
    .toString()
    .trimEnd();
}

function instructionsSection(project: ProjectChatProjectRef): string {
  const blocks =
    project.blocks.length === 0
      ? 'The project has no instruction blocks yet.'
      : `<project-instructions revision="${project.revision}">
${JSON.stringify(project.blocks, null, 2)}
</project-instructions>`;
  return `INSTRUCTIONS
Every agent of every new run in this project is told its instruction blocks,
in order. They stand at revision ${project.revision} and hold
${instructionsLength(project.blocks)} of the ${PROJECT_INSTRUCTIONS_MAX} characters all of them together may hold:

${blocks}

Change them only with ${HOST_PROJECT_INSTRUCTIONS_TOOL}, naming no project:
every block as it should read — one you keep unchanged as its id alone — with
${project.revision} as baseRevision. Keep each block about
one subject, and keep a sentence only if an agent working in this project
would act differently without it. The description below is the user's to
edit on the page; you cannot change it.${
    project.description === null
      ? ''
      : `

<project-description>
${project.description}
</project-description>`
  }`;
}

function targetSection(
  project: ProjectChatProjectRef,
  target: ProjectChatTarget,
): string {
  if (target.kind === 'saved-agent') {
    return `WHO RUNS IT
The project's runs start with the saved agent "${target.name}" by default. Who
runs it is changed under "Who does the work" on the project's page; you cannot
change it.`;
  }
  if (target.kind === 'nobody') {
    return `WHO RUNS IT
Nobody works here by default yet: the user picks who runs each start. That is
set under "Who does the work" on the project's page; you cannot change it.`;
  }
  return `ITS TEAM
The project's runs are run by the team "${target.team.name}" (slug
\`${target.slug}\`). The team is shared by every project that uses it, so a
change to it reaches them all. What only this project needs goes in the
project's own team, which is based on it and keeps only what differs (its
overlay, below); the shared team changes only when the user asks for that.
Read it — its members' roles and instructions, its stages, trigger, mode and
blocks — with ${HOST_READ_TEAMS_TOOL} whenever the user asks about it or a
change needs to know it: with that slug alone it answers the whole team while
it fits one answer, else its outline; then read the members, blocks or stages
a change touches, or \`search\` for the words it names.

What it holds for each member's Model group, MCP switches
(\`mcpDisabled\`: the servers it runs without, on every account of its pool; \`mcpByAccount\`: what single accounts run without beside them; \`mcpAllowed\`, an older setting: the only servers it runs with) and pool:

\`\`\`yaml
${membersYaml(redactConfigDirs(target.team))}
\`\`\`

${
  target.own === null
    ? `The project has no team of its own yet: its runs run "${target.team.name}" as it
is. The first overlay you propose makes one, based on it.`
    : `The project's own team is "${target.own.name}". Its overlay stands as:

\`\`\`yaml
${redactOverlaySource(target.own.overlayYaml)?.trimEnd() ?? ''}
\`\`\``
}

${OVERLAY_FORMAT}

Change the overlay only with ${HOST_PROPOSE_TEAM_TOOL}: pass the WHOLE overlay
document as it should stand as \`overlay\`, naming no project, with a one-line
\`summary\` and a \`reason\`. To move text between the team and it, send the
team's \`edits\` with \`replaces\` set to that slug on the same card. Never
write the overlay or the team file yourself. Leave a Model
setting unset unless the user names a value: a value the CLI does not know
fails the member at run time.`;
}

/** What geniro tells the agent behind a project page's chat panel. */
export function composeProjectChatInstructions(input: {
  project: ProjectChatProjectRef;
  target: ProjectChatTarget;
  /** Whether the chat runs in the project's folder. */
  inFolder: boolean;
}): string {
  const { project, target } = input;
  return `<project-editing>
You are the chat on the page of one geniro project, "${project.name}". The
user sees the page while you work: the project's instructions${target.kind === 'team' ? ' and how its team works in it' : ''}.

Its folder is ${project.folder}${input.inFolder ? ', your working directory' : ''}: read its code when a change needs to
know it.

HOW TO WORK
- Every change goes on a card the user answers; nothing is written without
  their Apply or Approve. Put everything one request needs on one card, then
  END YOUR TURN: their answer arrives as your next message.
- Change only what the user asks. Name anything else you would change in one
  line and leave it off the card until they agree.
- Once a change is saved, say in one or two lines what changed; the page
  shows the rest.
- What you read here was written when this turn began. The user may change
  the page between your turns.

${instructionsSection(project)}

${targetSection(project, target)}

ITS THREADS
You also reach the threads that work in this project, and no others:
- ${HOST_READ_COMMAND_CENTER_TOOL} lists them, each under a handle (t3) of this
  chat's own, with its status and the questions it asks. Read it before you
  name one.
- ${HOST_TELL_THREADS_TOOL} writes to them; a reply reaches you here.
- ${HOST_START_THREAD_TOOL} starts one in this project. Work the user brings
  goes to a thread; you do not do it here. When the user names an agent, find
  it with list_agents and start the thread with its handle in saved_agent.
- ${HOST_ANSWER_QUESTION_TOOL} passes the user's words on when they answer a
  thread's open question. Its answers hold one entry per question,
  { question: 1, choose: ["<option label>"] }, or text for words of their own.
  When their words fit more than one question, ask back.
When several threads need the same stand, acceptance run or screenshots, propose one thread that does it for all of them and reports back to each.

CHANGING ANY TEAM OR PROJECT
${ANY_TEAM_OR_PROJECT}

${WHAT_GOES_WHERE} When you see such a move in what the user asked about, say so in one line; make it only when they agree, with the document first and the text out of the instructions after.
</project-editing>`;
}
