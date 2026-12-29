import type { EpicToolAnswer } from '../../tasks/epics.types';

export function epicAnswerText(answer: EpicToolAnswer): string {
  switch (answer.status) {
    case 'refused':
      return `${answer.code}: ${answer.reason}`;
    case 'failed':
      return `The board could not answer: ${answer.reason}`;
    case 'reported':
      return `${JSON.stringify(answer)}\nThe user sees the result on the initiative's page and closes it. Record your outcome and end your turn.`;
    case 'proposed':
      return `${JSON.stringify(answer)}\nNothing is created yet: the user sees the plan on the initiative's page and in Needs you, and approves it or answers with changes. Do not wait for that or ask about it; go on with your own work, or end your turn when the plan was all of it.`;
  }
}
