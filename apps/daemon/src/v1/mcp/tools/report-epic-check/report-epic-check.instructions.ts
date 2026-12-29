import {
  HOST_PLAN_EPIC_TOOL,
  HOST_REPORT_EPIC_CHECK_TOOL,
} from '../../../agents/chat.types';

export function reportEpicCheckInstructions(): string {
  return `Answer each condition of an initiative you were started to check as a whole: \`met\`, \`not_met\` or \`not_checked\`, with what you saw. Name each by its number in the list your first message gave you, counted from 1. Use it once, after you tried them all, when your first message asked you to check an initiative; from any other thread it is refused CHECK_ONLY. Mark \`not_checked\` what this machine cannot show, never guess. When a condition is not met, propose the task that would meet it with ${HOST_PLAN_EPIC_TOOL}. Do NOT use ${HOST_REPORT_EPIC_CHECK_TOOL} for a card's own report (update_task).`;
}
