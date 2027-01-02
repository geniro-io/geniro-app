import {
  HOST_PLAN_EPIC_TOOL,
  HOST_REPORT_EPIC_CHECK_TOOL,
} from '../../agents/chat.types';
import { EPIC_NOTES_IN_BRIEF_MAX } from '../epics.types';
import type { TaskHandoff, TaskStatus, TaskType } from '../tasks.types';
import { EPIC_TASK_FINISH_EXAMPLE } from './task-handoff';
import { TASK_TYPE_FACTS } from './task-types';

export interface BriefedTask {
  id: string;
  /** Its key (WEB-41), else its title in quotes. */
  name: string;
  title: string;
  status: TaskStatus;
  handoff: TaskHandoff | null;
  reportedAt: Date | null;
}

export interface BriefedEpic {
  name: string;
  title: string;
  goal: string | null;
  doneWhen: readonly string[];
}

const STATUS_WORD: Record<TaskStatus, string> = {
  backlog: 'in the backlog',
  todo: 'to do',
  in_progress: 'in progress',
  in_review: 'in review',
  done: 'done',
  failed: 'failed',
  canceled: 'canceled',
};

/** What a task of an epic is told about the whole, after its own text. */
export function epicTaskBrief(input: {
  epic: BriefedEpic;
  tasks: readonly BriefedTask[];
  ownId: string;
  waitedFor: readonly string[];
}): string {
  const { epic, tasks, ownId, waitedFor } = input;
  const notes = notesInOrder(tasks, ownId, waitedFor);
  return [
    `This task is part of the initiative ${epic.name} “${epic.title}”.`,
    ...(epic.goal === null ? [] : [`Goal: ${epic.goal}`]),
    ...(epic.doneWhen.length === 0
      ? []
      : [
          `The initiative is done when: ${epic.doneWhen.map((text, index) => `${index + 1}) ${text}`).join(' ')}`,
        ]),
    `Its tasks: ${tasks
      .map(
        (task) =>
          `${task.name} ${task.id === ownId ? 'yours' : STATUS_WORD[task.status]}`,
      )
      .join(' · ')}`,
    ...notes,
    'If they disagree, your own task wins, then these notes, then the goal of the initiative.',
    `When you finish, one call sends your report, the new column and \`handoff\` together: \`${EPIC_TASK_FINISH_EXAMPLE}\`. File no task into the initiative on your own judgement: when it needs another task or another order, propose it with \`${HOST_PLAN_EPIC_TOOL}\` and go on with yours.`,
  ].join('\n');
}

function notesInOrder(
  tasks: readonly BriefedTask[],
  ownId: string,
  waitedFor: readonly string[],
): string[] {
  const finished = tasks
    .filter((task) => task.handoff !== null && task.id !== ownId)
    .sort(
      (a, b) =>
        Number(waitedFor.includes(b.id)) - Number(waitedFor.includes(a.id)) ||
        (b.reportedAt?.getTime() ?? 0) - (a.reportedAt?.getTime() ?? 0),
    );
  if (finished.length === 0) {
    return [];
  }
  const lines: string[] = [];
  const left: string[] = [];
  let used = 0;
  for (const task of finished) {
    const line = noteLine(task);
    if (used + line.length > EPIC_NOTES_IN_BRIEF_MAX) {
      left.push(task.name);
      continue;
    }
    used += line.length;
    lines.push(line);
  }
  return [
    'Notes from finished tasks, the ones you waited for first, then the newest:',
    ...lines,
    ...(left.length === 0
      ? []
      : [`Notes not shown here, read them with get_task: ${left.join(', ')}`]),
  ];
}

function noteLine({ name, handoff }: BriefedTask): string {
  const parts = [
    `Changed: ${handoff!.changed}`,
    ...(handoff!.follow === '' ? [] : [`Follow: ${handoff!.follow}`]),
    ...(handoff!.leftPlan === ''
      ? []
      : [`Left the plan: ${handoff!.leftPlan}`]),
  ];
  return `${name} — ${parts.join(' ')}`;
}

const TYPE_LINES = (Object.keys(TASK_TYPE_FACTS) as TaskType[])
  .filter((type) => type !== 'epic')
  .map(
    (type) =>
      `- ${type}: ${TASK_TYPE_FACTS[type].meaning}; ends with ${TASK_TYPE_FACTS[type].result}.`,
  )
  .join('\n');

/** The planner's first message. */
export function epicPlanBrief(input: {
  epic: BriefedEpic;
  revision: number;
  held: readonly BriefedTask[];
  files: readonly string[];
  instructions: string | null;
  asked: string | null;
}): string {
  const { epic, revision, held, files, instructions, asked } = input;
  return [
    `Plan the initiative ${epic.name} “${epic.title}”.`,
    epic.goal ??
      'It has no goal written yet: work it out from its title and the project, and say in the note what you took it to be.',
    ...(asked === null
      ? []
      : [`What the user asked to change in the last plan: ${asked}`]),
    ...(held.length === 0
      ? []
      : [
          `It already holds: ${held.map((task) => `${task.name} “${task.title}” (${STATUS_WORD[task.status]})`).join('; ')}. Name each one you keep.`,
        ]),
    ...(files.length === 0
      ? []
      : [
          `Files attached to the initiative:\n${files.map((path) => `- ${path}`).join('\n')}`,
        ]),
    `Read the project first, and change no files: this thread only plans. Then call \`${HOST_PLAN_EPIC_TOOL}\` once, with \`epic: "${epic.name}"\` and \`base_revision: ${revision}\`: the tasks in the order to do them, what each waits for, and the conditions the whole is done by. Each task is worked by an agent of its own, in its own worktree with its own pull request, and one that waits for another starts from merged code. So cut the work where each part can be merged alone, and prefer a few whole tasks to many small ones.`,
    `Types:\n${TYPE_LINES}`,
    ...(instructions === null ? [] : [instructions]),
    'The plan creates nothing until the user approves it on the initiative’s page. Once you proposed it, end your turn: do not ask whether to go on, whatever these instructions say about approval.',
  ].join('\n\n');
}

/** A whole `report_epic_check` call, as the checking agent is shown it. */
function epicCheckExample(epic: string): string {
  return `${HOST_REPORT_EPIC_CHECK_TOOL}(${JSON.stringify({
    epic,
    results: [
      { criterion: 1, verdict: 'met', evidence: 'what you saw' },
      { criterion: 2, verdict: 'not_met', evidence: 'what you saw' },
    ],
  })})`;
}

/** The first message of the fresh agent that checks the whole. */
export function epicCheckBrief(input: {
  epic: BriefedEpic;
  tasks: readonly BriefedTask[];
  instructions: string | null;
  /** Main cut a worktree for this check; else it stands in the project's own folder. */
  ownWorktree: boolean;
}): string {
  const { epic, tasks, instructions, ownWorktree } = input;
  return [
    `Check the initiative ${epic.name} “${epic.title}” as a whole. Its tasks are closed; you worked on none of them.`,
    ...(epic.goal === null ? [] : [`Goal: ${epic.goal}`]),
    `Its conditions:\n${epic.doneWhen.map((text, index) => `${index + 1}. ${text}`).join('\n')}`,
    `Its tasks: ${tasks.map((task) => `${task.name} “${task.title}” (${STATUS_WORD[task.status]})`).join('; ')}`,
    ownWorktree
      ? 'This folder is a worktree made for this check from the project’s local checkout, which may be behind. First bring it to the newest merged code: fetch, and move it to the branch the tasks were merged into. If you cannot, or a task is not merged, say so in your answers.'
      : 'This folder is the project’s own, with whatever the user has in it: leave its branch and files as they are, and say in your answers which code you checked.',
    'Try each condition on the real product as far as this machine allows, not only by reading the code or the reports, and change no code.',
    `Then call \`${HOST_REPORT_EPIC_CHECK_TOOL}\` once with \`epic: "${epic.name}"\` and one answer per condition, in \`results\`: its number from the list above, counted from 1, \`met\`, \`not_met\` or \`not_checked\`, and what you saw. For example: \`${epicCheckExample(epic.name)}\`. If one is not met, also propose the task that would meet it with \`${HOST_PLAN_EPIC_TOOL}\`. The user closes the initiative; you do not.`,
    ...(instructions === null ? [] : [instructions]),
  ].join('\n\n');
}
