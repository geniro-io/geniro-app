/** How the user starts a card by hand: the task panel's button, or its ⋯ menu once the card has a thread. */
export function runTaskStep(task: { runId?: string | null }): string {
  return task.runId
    ? 'open the task and choose Run task in its ⋯ menu'
    : 'open the task and press Run task';
}
