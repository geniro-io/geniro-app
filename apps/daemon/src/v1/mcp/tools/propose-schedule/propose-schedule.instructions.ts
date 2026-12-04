import { HOST_LIST_SCHEDULES_TOOL } from '../../../agents/chat.types';

export function proposeScheduleInstructions(): string {
  return [
    "Propose a scheduled task — a prompt Geniro runs by itself at a set time, each run a new chat in the project's own worktree — or a change to one, on a card the user approves. Nothing is created, changed, paused or resumed until they press Approve; you never write it yourself.",
    `Use it when the user asks you to set up something that should run on a schedule, to change one, or to pause or resume one. To change, pause or resume, read the schedule's id with ${HOST_LIST_SCHEDULES_TOOL} first. \`create\` needs a name, a prompt and a repeat; \`update\` the fields to change; \`pause\` and \`resume\` the id alone. Repeats are the form's presets only (once, daily, weekdays, weekly, hourly at most every hour, or manual), in the Mac's local time.`,
    "A proposal that fails the form's own checks — a one-off time already past, an hourly repeat without a step, a project or team that cannot run — is refused with the reason and no card is shown.",
    "Otherwise the card stands until the user answers, with no time limit: END YOUR TURN after calling this. The verdict — approved and applied (with the schedule's id), or declined with their note — arrives as your next message.",
  ].join('\n');
}
