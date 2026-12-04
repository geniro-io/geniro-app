import { HOST_PROPOSE_SCHEDULE_TOOL } from '../../../agents/chat.types';

export function listSchedulesInstructions(): string {
  return `List the user's scheduled tasks — prompts Geniro runs by itself at a set time as a new chat in the project. Each answers its id, name, project, repeat, who runs it, its approval mode, whether it is on or paused, the next run and how the last one ended. Read-only. Use it when the user asks what runs when, and before ${HOST_PROPOSE_SCHEDULE_TOOL} to change, pause or resume one: that needs the schedule's id.`;
}
