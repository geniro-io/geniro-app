import { HOST_PROPOSE_SCHEDULE_TOOL } from '../../../agents/chat.types';

export function listSchedulesInstructions(): string {
  return `List the user's scheduled tasks — prompts Geniro runs by itself at a set time as a new chat in the project. Each answers its id, name, project, repeat, who runs it, its approval mode, whether it is on or paused, the next run and how the last one ended. Read-only. With \`scheduleId\` it answers that one schedule and its whole prompt. Use it when the user asks what runs when or what a schedule says, and before ${HOST_PROPOSE_SCHEDULE_TOOL} on one that exists: that needs the schedule's id, and changing part of a prompt needs the text as it stands.`;
}
