import { HOST_LIST_SCHEDULES_TOOL } from '../../../agents/chat.types';

export function proposeScheduleInstructions(): string {
  return [
    "Propose a scheduled task — a prompt Geniro runs by itself at a set time, each run a new chat in the project's own worktree — or a change to one, on a card the user approves. Nothing is created, changed, paused, resumed, deleted or started until they press the card's button; you never do it yourself.",
    `Use it when the user asks you to set up something that should run on a schedule, to change one, to pause or resume one, to delete one, or to run one now. For anything but \`create\`, read the schedule's id with ${HOST_LIST_SCHEDULES_TOOL} first. \`create\` needs a name, a prompt and a repeat; \`update\` the fields to change; \`pause\`, \`resume\`, \`delete\` and \`run_now\` the id alone. Repeats are the form's presets only (once, daily, weekdays, weekly, hourly at most every hour, or manual), in the Mac's local time.`,
    `\`prompt\` replaces the whole text: to change part of it, read it first with ${HOST_LIST_SCHEDULES_TOOL} and its \`scheduleId\`, then send the full new text. \`delete\` cannot be undone; the schedule's past chats and branches stay. \`run_now\` starts one run beside the repeat and works on a paused schedule too, but not while its last run is at work. An approved \`delete\` or \`run_now\` covers only what its card showed: when the schedule's prompt or run settings change before it is carried out, nothing happens and you are told to raise a new card. So to change a schedule and then try it, propose \`run_now\` only after the answer to the change.`,
    "A proposal that fails the form's own checks — a one-off time already past, an hourly repeat without a step, a project or team that cannot run, a `run_now` while the last run is at work — is refused with the reason and no card is shown.",
    'Otherwise the card stands until the user answers, with no time limit: END YOUR TURN after calling this. The verdict — approved and carried out, approved but not carried out with the reason, or declined with their note — arrives as your next message; in a team run it comes to the lead.',
  ].join('\n');
}
