import { z } from 'zod';

import {
  type ArgSynonyms,
  withSynonymProperties,
} from '../../../utils/tool-arg-synonyms';
import {
  CHAT_APPROVAL_MODES,
  type ChatApprovalMode,
  HOST_PLAN_EPIC_TOOL,
  type HostBoardTool,
} from '../../agents/chat.types';
import { AgentKind } from '../../runs/runs.types';
import type { TaskBoardTool } from '../../teams/teams.types';
import {
  AUTOPILOT_PICKUP_SECONDS,
  BOARD_LIST_TASKS_DEFAULT_LIMIT,
  BOARD_LIST_TASKS_MAX_LIMIT,
  TASK_BLOCKED_BY_MAX,
  TASK_DESCRIPTION_MAX,
  TASK_FILES_MAX,
  TASK_HANDOFF_FIELD_MAX,
  TASK_LABEL_MAX,
  TASK_LABELS_MAX,
  TASK_PRIORITIES,
  TASK_REPORT_MAX,
  TASK_RUN_CONFIG_FIELDS,
  TASK_SOURCE_REF_MAX,
  TASK_STATUSES,
  TASK_STORED_BYTES_MAX,
  TASK_TITLE_MAX,
  TASK_TYPES,
  TASK_UPLOAD_MAX_BYTES,
  type TaskPriority,
  type TaskStatus,
  type TaskType,
} from '../tasks.types';
import { MAX_REPORT_IMAGES } from './report-images';
import { EPIC_TASK_FINISH_EXAMPLE } from './task-handoff';
import { TASK_TYPE_FACTS } from './task-types';

/**
 * The board tools as an agent that has never seen this repository reads them.
 *
 * The listing is the whole manual: every argument says what it means, its
 * format, its bounds and its default, every enum is spelled with what each
 * value means, and every value that belongs to the MACHINE rather than to the
 * schema (labels in use, CLIs, models, teams) names the tool that lists it.
 * The descriptions join the audited set in `mcp-server.service.spec.ts`.
 */

/** What each column means — the sentence an agent picks a column by. */
export const TASK_STATUS_MEANINGS: Readonly<Record<TaskStatus, string>> = {
  backlog:
    'parked — noted but not queued (the default for a new card); nothing starts work on it unless a project’s autopilot takes work from `backlog`, which list_projects would show',
  todo: 'queued and ready to be worked — on most boards the autopilot intake, where an ARMED project starts an agent on it by itself',
  in_progress: 'being worked right now, normally by an agent run started on it',
  in_review: 'the work is done and waits for a person to review it',
  done: 'finished — nothing is left to review',
  failed:
    'could not be done (the report says why); the autopilot also parks a card here after repeated failed runs',
  canceled:
    'not needed any more — closed without being done; it holds no other card back',
};

const TASK_TYPE_MEANINGS = Object.fromEntries(
  TASK_TYPES.map((type) => [type, TASK_TYPE_FACTS[type].meaning]),
) as Record<TaskType, string>;

/** `update_task`'s `handoff`, as an agent writes it. */
const noteField = z.string().trim().max(TASK_HANDOFF_FIELD_MAX);
export const HandoffArgsSchema = z.strictObject({
  changed: noteField.min(1),
  follow: noteField.default(''),
  left_plan: noteField.default(''),
});

const HANDOFF_ARG = {
  type: 'object',
  properties: {
    changed: { type: 'string', description: 'What this task changed.' },
    follow: {
      type: 'string',
      description: 'What the tasks after it must follow or know.',
    },
    left_plan: {
      type: 'string',
      description: 'Where the work left the plan, or "Nothing".',
    },
  },
  required: ['changed'],
  additionalProperties: false,
  description:
    `The note a task of an initiative leaves for the tasks after it, each part at most ${TASK_HANDOFF_FIELD_MAX} characters. ` +
    'Required to move such a task to `in_review` or `done`: without it the move is refused (HANDOFF_REQUIRED) and ' +
    `nothing is saved. Send it in the same call as \`status\` and \`report\`: \`${EPIC_TASK_FINISH_EXAMPLE}\`. Replaces an earlier note.`,
};

export const TASK_PRIORITY_MEANINGS: Readonly<Record<TaskPriority, string>> = {
  none: 'not triaged yet (the default)',
  urgent: 'drop everything',
  high: 'next up',
  medium: 'normal',
  low: 'whenever there is time',
};

export const APPROVAL_MODE_MEANINGS: Readonly<
  Record<ChatApprovalMode, string>
> = {
  auto: 'the agent runs every tool without asking (what an unattended autopilot run always uses)',
  ask: 'the agent asks the user before each tool that needs permission',
  acceptEdits:
    'file edits inside the folder are approved, every other permission asks (not every CLI offers it — board_vocabulary lists each CLI’s modes)',
  plan: 'read-only: the agent plans and changes nothing',
  autoReview:
    'the CLI’s own reviewer approves routine tool calls and asks the user about risky ones (only Grok Build offers it — board_vocabulary lists each CLI’s modes)',
};

const enumList = <T extends string>(meanings: Readonly<Record<T, string>>) =>
  Object.entries(meanings)
    .map(([value, meaning]) => `\`${value}\` = ${meaning as string}`)
    .join('; ');

const AGENT_KINDS = Object.values(AgentKind);

const AUTOPILOT_HAZARD =
  `AUTOPILOT: a project whose autopilot is ARMED starts an agent, by itself and within about ${AUTOPILOT_PICKUP_SECONDS} seconds, on ` +
  'any card that lands in its intake column (usually `todo`; list_projects says which projects are armed and which ' +
  'column each takes work from). So put a card in the intake column of an armed project ONLY when you mean an agent ' +
  'to start on it now — otherwise use `backlog` (or `todo` where `backlog` itself is the armed intake). A conversation ' +
  'not running in `auto` approval is refused: on a board whose autopilot is ARMED, putting a card in its intake ' +
  'or changing any existing card (only the run working a card may still report it and move it to a non-intake ' +
  'column); and on any board, setting a card’s approval to `auto` or changing an EXISTING card’s run configuration (' +
  TASK_RUN_CONFIG_FIELDS.join(', ') +
  ') — file in a quiet column and tell the user what to change instead. ' +
  'The answer says when a card landed in an armed intake.';

/** What both writers say of the initiative a card belongs to. */
const EPIC_ARG_HINT =
  'Use it when the USER asked for that card to be in that initiative; on your own judgement propose the change with ' +
  `\`${HOST_PLAN_EPIC_TOOL}\` instead. It starts nothing and moves no card to another column.`;

/**
 * Said by both writers: their names sit beside the CLIs' own checklist tools
 * (claude's TaskCreate/TaskUpdate, a todo tool), and the two are easy to swap.
 */
const NOT_A_CHECKLIST =
  'These cards are the user’s shared project board, shown in the app — NOT your own working checklist (TaskCreate, ' +
  'TodoWrite or a todo list): never use these tools to track your own steps.';

const PROJECT_ARG = {
  type: 'string',
  description:
    'The project — its id, its card key (e.g. "GEN", case-insensitive) or its exact name. list_projects lists them.',
};

const TASK_REF_ARG = {
  type: 'string',
  description:
    'The card — its key (e.g. "GEN-53", case-insensitive) or its id. list_tasks finds keys.',
};

const TASK_REF_SYNONYMS: ArgSynonyms = {
  key: 'task',
  task_id: 'task',
  taskId: 'task',
  id: 'task',
};

/** The board tools that read a synonym of one of their own arguments. */
export const BOARD_TOOL_SYNONYMS: Readonly<
  Partial<Record<HostBoardTool, ArgSynonyms>>
> = {
  get_task: TASK_REF_SYNONYMS,
  update_task: TASK_REF_SYNONYMS,
};

/** The call a refusal of these tools about the call's shape opens with. */
export const BOARD_TOOL_CALLS: Readonly<
  Partial<Record<HostBoardTool, string>>
> = {
  get_task:
    'call get_task({task: "<card key or id>"}) — or get_task({}) for the card this conversation works.',
  update_task:
    'call update_task({task: "<card key or id>", <only the fields to change>}) — task may be left out for the card this conversation works.',
};

const STATUS_ARG = {
  type: 'string',
  enum: [...TASK_STATUSES],
  description: `The board column. ${enumList(TASK_STATUS_MEANINGS)}.`,
};

const PRIORITY_ARG = {
  type: 'string',
  enum: [...TASK_PRIORITIES],
  description: `How urgent the card is. ${enumList(TASK_PRIORITY_MEANINGS)}.`,
};

const MB = 1024 * 1024;

/** Where a card's copied files may come from, in the words both `files` and `report` use. */
const COPY_FOLDERS =
  'only from the folder this conversation works in, the system temp folders (/tmp and the OS temp directory, ' +
  "where scratch files go), the card's project folder (its .geniro/ included) and the card's own folder or " +
  'worktree as they were before this call (a `folder` set in the same call counts from the next call, so ' +
  'attach the files from it then) — a path anywhere else is refused, and the answer names the allowed folders';

/** `files` as both writers take it; `adds` is the update form's wording. */
function filesArg(adds: boolean): Record<string, unknown> {
  return {
    type: 'array',
    items: { type: 'string' },
    minItems: 1,
    maxItems: TASK_FILES_MAX,
    description:
      'Absolute paths of local files to attach — screenshots, mock-ups, a Markdown spec, any file — or ' +
      '`pasted:1` for the newest picture a person sent into this conversation (`pasted:2` the one before, up to ' +
      '`pasted:99`): a picture pasted into the chat reaches you without a path, so name it that way. Each is COPIED ' +
      "into the card's own storage, where it stays until the card is deleted and is listed with the card's other " +
      "files (get_task gives each one's path); the agent working the card is told the paths and opens them itself. " +
      `Put a brief longer than ${TASK_DESCRIPTION_MAX} characters in a Markdown file here and keep \`description\` ` +
      'to a summary that points at it: the agent reads the file when it needs it. ' +
      `Copied ${COPY_FOLDERS}. Limits: ${TASK_FILES_MAX} files per card, ${TASK_UPLOAD_MAX_BYTES / MB} MB per file, ` +
      `${TASK_STORED_BYTES_MAX / MB} MB of copies per card. A path that cannot be attached is named in the answer ` +
      `with its reason and the others still attach, but a list of more than ${TASK_FILES_MAX} paths refuses the ` +
      'whole call and copies nothing; a file already on the card is not copied twice.' +
      (adds
        ? " ADDS to the card's files — it never removes one; omit to leave them as they are."
        : ' Optional.'),
  };
}

/**
 * The card's own fields both writers take. `nullable` is the update form:
 * there `null` clears a field (and hands a run-configuration field back to the
 * project), where create simply omits it.
 */
/**
 * How a card's text names a local file, the same rule the preamble's file-link
 * sentence gives (TWIN: `GENIRO_UI_PREAMBLE` in `agents/utils/agent-instructions.ts`).
 */
const FILE_LINK_HINT =
  "Name a local file with a link to its full path, `[name](/full/path)`; `open:` or `reveal:` before the path chooses whether a click opens it in the app's file viewer or shows it in Finder.";

function cardFieldArgs(nullable: boolean): Record<string, unknown> {
  const clear = (what: string) =>
    nullable ? ` Pass null to ${what}; omit to leave it as it is.` : '';
  const type = (base: string) => (nullable ? [base, 'null'] : base);
  const inherit = (field: string) =>
    nullable
      ? ` Pass null to inherit the project's ${field} again; omit to leave it as it is.`
      : ` Omit to inherit the project's ${field} (list_projects shows it) — the usual choice.`;
  return {
    type: {
      type: 'string',
      enum: [...TASK_TYPES],
      description: `What the card is. ${enumList(TASK_TYPE_MEANINGS)}. A type is not a label: say it here only.${nullable ? ' Omit to leave it as it is.' : ` An \`epic\` is filed with no tasks; propose them with \`${HOST_PLAN_EPIC_TOOL}\`.`}`,
    },
    title: {
      type: 'string',
      description: `One line naming the work, 1–${TASK_TITLE_MAX} characters after trimming.${nullable ? ' Omit to leave it as it is.' : ''}`,
    },
    description: {
      type: type('string'),
      description:
        `The brief, as markdown, at most ${TASK_DESCRIPTION_MAX} characters — what the agent or person working ` +
        'the card is given, so write everything needed to do it without asking: the problem, the goal, ' +
        'constraints, and how to verify. ' +
        FILE_LINK_HINT +
        (nullable
          ? ' Pass null to clear it; omit to leave it as it is.'
          : ' Optional.'),
    },
    priority: {
      ...PRIORITY_ARG,
      description: `${PRIORITY_ARG.description}${nullable ? ' Omit to leave it as it is.' : ' Default `none`.'}`,
    },
    labels: {
      type: 'array',
      items: { type: 'string' },
      maxItems: TASK_LABELS_MAX,
      description:
        `Labels, at most ${TASK_LABELS_MAX}, each 1–${TASK_LABEL_MAX} characters with no control characters. ` +
        'Any text is accepted — a new label is created by using it — but use the ones already on the board ' +
        '(board_vocabulary lists them): a label can carry INSTRUCTIONS that every agent run on the card receives. ' +
        'One that differs from a board label only in case, spacing or a trailing plural s is written as that label, ' +
        'and the answer says which it took.' +
        (nullable
          ? ' REPLACES the whole list — send every label the card should keep; [] removes them all; omit to leave them.'
          : ' Default none.'),
    },
    blockedBy: {
      type: 'array',
      items: { type: 'string' },
      maxItems: TASK_BLOCKED_BY_MAX,
      description:
        `The cards this card waits on — each a card key (e.g. "GEN-12") or id of the SAME project, at most ${TASK_BLOCKED_BY_MAX}. ` +
        'Use it to say "do this only after that": while any of them is not in `done` or `canceled`, an armed autopilot does not ' +
        'start this card and lists it as blocked by them; it starts the card once all are closed. A person’s Run ' +
        'press, or a start from the command center, still starts it. Refused, with nothing saved, when a card would ' +
        'wait on itself, on another project’s card, on a card that does not exist, or on a card that already waits ' +
        'on it directly or through others (a loop neither could leave). A deleted card stops blocking.' +
        (nullable
          ? ' REPLACES the whole list — send every card it should still wait on; [] removes them all; omit to leave them.'
          : ' Default none.'),
    },
    dueDate: {
      type: type('string'),
      description: `The day it is due, as a calendar date YYYY-MM-DD (no time, no zone).${clear('clear it')}${nullable ? '' : ' Optional.'}`,
    },
    folder: {
      type: type('string'),
      description:
        "An absolute path to an EXISTING directory the card's agent works in (a git repository; the agent works " +
        `in a fresh worktree cut from it, unless createWorktree is false).${inherit('folder')}`,
    },
    agentKind: {
      type: type('string'),
      enum: nullable ? [...AGENT_KINDS, null] : [...AGENT_KINDS],
      description:
        `Which CLI agent runs the card: ${AGENT_KINDS.map((kind) => `\`${kind}\``).join(', ')} ` +
        '(board_vocabulary says which are installed).' +
        inherit('agent'),
    },
    model: {
      type: type('string'),
      description:
        "The model id, exactly as that CLI spells it — board_vocabulary with `agentKind` lists them. Inherits only while the card's agent is the project's agent." +
        inherit('model'),
    },
    effort: {
      type: type('string'),
      description:
        'The reasoning-effort level id for that CLI and model — board_vocabulary with `agentKind` lists them.' +
        inherit('effort'),
    },
    approval: {
      type: type('string'),
      enum: nullable
        ? [...CHAT_APPROVAL_MODES, null]
        : [...CHAT_APPROVAL_MODES],
      description: `How the card's agent asks for permission. ${enumList(APPROVAL_MODE_MEANINGS)}. A conversation not itself running in \`auto\` approval cannot set \`auto\` here.${inherit('approval mode')}`,
    },
    configDir: {
      type: type('string'),
      description:
        "An absolute path to an EXISTING agent config directory (a CLI profile — another account's login, settings " +
        'and plugins). Directories already used on the board are listed by board_vocabulary.' +
        inherit('config directory'),
    },
    teamSlug: {
      type: type('string'),
      description:
        'Run the card through this saved TEAM instead of a single agent — its library slug, ' +
        'listed by board_vocabulary. The card decides over the project: whichever of the two is more specific and ' +
        'names an agent or a team is what runs, and on one level a team wins over an agent.' +
        inherit('team'),
    },
    agentId: {
      type: type('string'),
      description:
        'Run the card as this saved agent — its handle, as list_agents gives it. It brings its own model, approval ' +
        'and account, so set none of those beside it.' +
        inherit('worker'),
    },
    createWorktree: {
      type: type('boolean'),
      description:
        "Whether the card's agent gets a git worktree and branch of its own. false: it works straight in the " +
        "folder's current checkout, on the branch that is out there, beside whatever the user has open — set it only " +
        'when the user asks for that. The autopilot then waits while another thread works in that folder or it holds ' +
        'uncommitted changes. A card whose worktree already stands keeps working in it.' +
        inherit('worktree setting'),
    },
  };
}

const TOOLS: Readonly<Record<HostBoardTool, TaskBoardTool>> = {
  list_projects: {
    name: 'list_projects',
    description:
      'List the projects on the task board — a project is a board of cards for one repository folder. For each: ' +
      'its id, name, card key (cards are numbered `<KEY>-<n>`, e.g. GEN-53), folder, the run configuration its ' +
      'cards inherit (agent, model, effort, approval mode, config directory, team — null means not set), its ' +
      'autopilot (whether it is ARMED and which column it takes work from), and how many cards each column holds. ' +
      'Use it when you need a project id or key, before creating a card, or to check whether a column is an armed ' +
      'intake. With `project` it answers that one project with its description and its instructions as blocks — ' +
      'what save_project_instructions changes. Do not use it to read cards — list_tasks does that.',
    inputSchema: {
      type: 'object',
      properties: {
        project: {
          type: 'string',
          description:
            'One project — its id, its card key (e.g. "GEN", case-insensitive) or its exact name: answers it alone, ' +
            'adding its description, its instruction blocks (id, title, text, in the order every run receives them), ' +
            'their `instructionsRevision`, and `instructionsChars` of the `instructionsMaxChars` they may hold ' +
            'together. Omit to list every project.',
        },
        include: {
          type: 'array',
          items: { type: 'string', enum: ['groups', 'label_instructions'] },
          description:
            'Extras a plain listing leaves out: `groups` (the sidebar groups a project’s groupId names: id, name, color, auto folder, auto team) and `label_instructions` (the global ones; with `project`, that project’s too). Omit for the plain listing.',
        },
      },
      additionalProperties: false,
    },
  },
  board_vocabulary: {
    name: 'board_vocabulary',
    description:
      'The card types with what each is for and must end with, and the values a card field can take that belong to this machine rather than to the schema: the labels already ' +
      'used on the board (and which carry instructions for the agent), the saved teams (slugs), the saved agents (handles), the CLI agents ' +
      'installed with the approval modes each offers, the config directories already in use, and — when you pass ' +
      '`agentKind` — that CLI’s model ids and effort levels, for its default profile and for each named one. `profiles` names ' +
      'the CLI profiles (accounts) Geniro knows, for the `configDir` of an agent in `run_team` or `propose_team`. Use it when you are about to set labels, a model, an ' +
      'effort, a team or a config directory on a card and need the exact spelling. Do not use it for anything ' +
      'the tool schemas already enumerate (columns, priorities, approval modes).',
    inputSchema: {
      type: 'object',
      properties: {
        agentKind: {
          type: 'string',
          enum: [...AGENT_KINDS],
          description:
            'Also list this CLI’s models and effort levels (the first listing for a CLI can take a few seconds). Omit to skip them.',
        },
        model: {
          type: 'string',
          description:
            'With `agentKind`: list the effort levels of THIS model, which can differ per model. Omit for the CLI’s general list.',
        },
        project: {
          type: 'string',
          description:
            'Accepted and does not narrow the answer: these values belong to this machine, and each label names the projects whose cards carry it.',
        },
      },
      additionalProperties: false,
    },
  },
  list_tasks: {
    name: 'list_tasks',
    description:
      'List cards on the board — key, id, type, title, column, priority, labels, due date, whether an agent run is ' +
      'attached, `waitingOn`: the keys of the cards blocking it that are not closed yet (empty when none), and, for a ' +
      'task of an initiative (type `epic`), its `epic` and `step`; an initiative has its `phase`, `progress` and what it `needsUser` for — ' +
      'ordered by column then position. Use it when you need to find a card (by words, label or ' +
      'column) or see what a board holds before filing a duplicate. Do not use it to read one card in full — ' +
      'get_task does that.',
    inputSchema: {
      type: 'object',
      properties: {
        project: {
          ...PROJECT_ARG,
          description: `${PROJECT_ARG.description} Omit for the project this conversation belongs to; one that belongs to none lists every project's cards.`,
        },
        type: {
          type: 'string',
          enum: [...TASK_TYPES],
          description: 'Only cards of this type. Omit for any.',
        },
        epic: {
          type: 'string',
          description:
            'Only the tasks of this initiative — its key (e.g. "GEN-40") or id. Omit for any.',
        },
        status: {
          type: 'array',
          items: { type: 'string', enum: [...TASK_STATUSES] },
          description: `Only cards in these columns. ${enumList(TASK_STATUS_MEANINGS)}. Omit for every column.`,
        },
        label: {
          type: 'string',
          description:
            'Only cards carrying this label (case-insensitive). Omit for any.',
        },
        query: {
          type: 'string',
          description:
            'Only cards whose key, title, description or `sourceRef` contain this text (case-insensitive). Omit for any.',
        },
        limit: {
          type: 'integer',
          minimum: 1,
          maximum: BOARD_LIST_TASKS_MAX_LIMIT,
          description: `At most this many cards, 1–${BOARD_LIST_TASKS_MAX_LIMIT}. Default ${BOARD_LIST_TASKS_DEFAULT_LIMIT}.`,
        },
      },
      additionalProperties: false,
    },
  },
  get_task: {
    name: 'get_task',
    description:
      'Read one card in full: key, type, title, description, column, priority, labels, due date, `tracker` (the issue a linked card’s text comes from, changed only there), `blockedBy` (each card ' +
      'it waits on: key, id, title, column) with `waitingOnBlockers` (true while any of them is not closed, so an ' +
      'armed autopilot will not start it), its own run ' +
      'configuration (a null field inherits the initiative’s, for a task of one, then the project’s, listed beside it), the agent’s report, its branch, ' +
      'worktree and run, `workplace` (whether that run works in a worktree of its own or in the folder’s current checkout), attached files (name, path and size of every one) and pull requests. A task of an initiative (type `epic`) also has its `epic`, the other tasks ' +
      'there (`epicTasks`) and the `handoff` note it left; an initiative has its `base_revision`, `done_when`, `tasks`, the ' +
      `\`proposal\` waiting for the user and its last \`check\`, which is what \`${HOST_PLAN_EPIC_TOOL}\` starts from.` +
      ' Use it when you need a card’s current state — the user ' +
      'can move a card at any time — or its full brief. When this conversation is WORKING a card, omit `task` to ' +
      'read that card. Do not use it to re-read a brief you were given at the start of the conversation.',
    inputSchema: withSynonymProperties(
      {
        type: 'object',
        properties: {
          task: {
            ...TASK_REF_ARG,
            description: `${TASK_REF_ARG.description} Omit to read the card this conversation is working (if it works one).`,
          },
        },
        additionalProperties: false,
      },
      TASK_REF_SYNONYMS,
    ),
  },
  create_task: {
    name: 'create_task',
    description:
      'File a new card on a project’s board. Use it whenever the user asks to create, file or add a ticket, task ' +
      'or card — never by editing files or calling the daemon’s HTTP API. Every field below is optional except ' +
      '`project`, `type` and `title`; an omitted run-configuration field (' +
      TASK_RUN_CONFIG_FIELDS.join(', ') +
      ') INHERITS the project’s (for a task of an initiative, the initiative’s first), and the answer names what was inherited. A new card goes to ' +
      '`backlog`, or to `todo` where `backlog` is an armed intake, unless you pass `status`. Pass `todo` only when the user asks for the work to be queued. ' +
      AUTOPILOT_HAZARD +
      ' ' +
      NOT_A_CHECKLIST +
      ' The answer gives the new card’s key, column and every field it holds, so you can report it without a ' +
      'second call. Do NOT use it to change an existing card — update_task does that — and look with list_tasks ' +
      'first if a similar card may already exist.',
    inputSchema: {
      type: 'object',
      properties: {
        project: PROJECT_ARG,
        ...cardFieldArgs(false),
        files: filesArg(false),
        status: {
          ...STATUS_ARG,
          description: `${STATUS_ARG.description} Default \`backlog\` (\`todo\` where \`backlog\` is an armed intake). Mind the autopilot: an armed project's intake column starts an agent.`,
        },
        epic: {
          type: 'string',
          description: `The open initiative of the same project to put the card in — its key (e.g. "GEN-40") or id. ${EPIC_ARG_HINT} Optional.`,
        },
        sourceRef: {
          type: 'string',
          description: `The key of the issue this card is for in another system (e.g. ENG-142 in Linear or Jira), 1–${TASK_SOURCE_REF_MAX} characters. A project holds one card per issue: a second is refused and the answer names the first. It links nothing: only the user links a card to its issue, with Take tasks on the board. Optional.`,
        },
      },
      required: ['project', 'type', 'title'],
      additionalProperties: false,
    },
  },
  update_task: {
    name: 'update_task',
    description:
      'Change a card — any of its fields, its column, and the agent report — in one call; only the fields you ' +
      'pass change. Use it when you change or move any card, and, when this conversation is WORKING a card, to finish it: ' +
      'send `report` together with `status` (`in_review` when there is something for a person to review, `done` ' +
      `only when nothing is left to review, \`failed\` when you could not do the task). A task of an initiative takes \`handoff: {changed, follow, left_plan}\` in that same call. For the card you are working, ` +
      '`task` may be omitted, and it may go to any column except a `backlog` or `todo` an ARMED autopilot takes ' +
      'work from (it would start the card again). Put it back in `backlog` or `todo` when the user asks or the ' +
      'work is put off; it stays there until you or a person moves it, also while you go on working. The run-owned fields — the run, branch, worktree, number and ' +
      'project — cannot be changed. ' +
      AUTOPILOT_HAZARD +
      ' ' +
      NOT_A_CHECKLIST +
      ' Do NOT use it to narrate progress while you work — a report is the final account — and do not use it to ' +
      'create a card (create_task) or delete one (delete_task).',
    inputSchema: withSynonymProperties(
      {
        type: 'object',
        properties: {
          task: {
            ...TASK_REF_ARG,
            description: `${TASK_REF_ARG.description} Omit ONLY to change the card this conversation is working.`,
          },
          ...cardFieldArgs(true),
          files: filesArg(true),
          status: {
            ...STATUS_ARG,
            description: `Move the card to this column. ${enumList(TASK_STATUS_MEANINGS)}. Omit to leave it where it is.`,
          },
          epic: {
            type: ['string', 'null'],
            description: `The open initiative of the same project to put the card in, or to move it to — its key (e.g. "GEN-40") or id; null takes the card out of its initiative. ${EPIC_ARG_HINT} Omit to leave it as it is.`,
          },
          fromStatus: {
            type: 'string',
            enum: [...TASK_STATUSES],
            description:
              'With `status`: the column you believe the card is in now. When it has moved since you read it, nothing ' +
              'is changed and the answer says where it is. Omit to move it from wherever it is.',
          },
          report: {
            type: 'string',
            description:
              `The agent's report on the work, as markdown, at most ${TASK_REPORT_MAX} characters: what changed, what ` +
              'was verified, what was deliberately left undone, and the pull request link when there is one. Each ' +
              'report REPLACES the previous one, so send the whole account. Reference screenshots as markdown images ' +
              'with ABSOLUTE paths — `![what it shows](/abs/path.png)` — and each is copied onto the card and the ' +
              `report pointed at the copy, at most ${MAX_REPORT_IMAGES} images per report, ${COPY_FOLDERS}. ` +
              'An image that cannot be copied is named in the answer with its reason. ' +
              FILE_LINK_HINT +
              ' Omit to leave the report as it is.',
          },
          handoff: HANDOFF_ARG,
        },
        additionalProperties: false,
      },
      TASK_REF_SYNONYMS,
    ),
  },
  delete_task: {
    name: 'delete_task',
    description:
      'Delete a card from the board for good — the same as the Delete in the card’s menu in the app. Use it ' +
      'when the user asks to delete or remove a card, and only then (a duplicate, a card filed by mistake, one copied ' +
      'to another project). It cannot be undone from the board: the card, its report and its attached files ' +
      'go. The chats that worked it stay (no longer tied to a card), its branch and commits stay, and its ' +
      'worktree is removed only when it holds no unsaved work. A conversation not running in `auto` approval ' +
      'is asked by the user to approve each call. The card this conversation is working cannot be deleted ' +
      'here — its run works for that card — and one another agent is working is refused (TASK_AGENT_WORKING) until ' +
      'that agent is stopped. Do NOT use it to finish or park a card — move it with ' +
      'update_task (`done`, `failed` or `backlog`) — nor to undo a card you just created unless the user ' +
      'wants it gone. ' +
      NOT_A_CHECKLIST +
      ' The answer names the card that was deleted and the column it was in.',
    inputSchema: {
      type: 'object',
      properties: {
        task: TASK_REF_ARG,
      },
      required: ['task'],
      additionalProperties: false,
    },
  },
};

/** Every board tool, in the order they are listed. */
export const BOARD_TOOLS: readonly TaskBoardTool[] = Object.values(TOOLS);

/**
 * The arguments a board tool accepts — read off its own schema, so the
 * listing and the refusal of an unknown argument cannot disagree.
 */
export function boardToolArgs(name: HostBoardTool): string[] {
  return Object.keys(TOOLS[name].inputSchema.properties ?? {});
}
