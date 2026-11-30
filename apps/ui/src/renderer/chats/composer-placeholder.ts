/**
 * The open chat's composer placeholder. A phone gets the short form: its
 * field is 16px, and a placeholder longer than one line wraps under itself.
 */
export function followUpPlaceholder({
  archived,
  working,
  team,
  narrow,
  lead = null,
}: {
  archived: boolean;
  working: boolean;
  team: boolean;
  narrow: boolean;
  /** A relay run's current lead, by name: the member a message goes to. */
  lead?: string | null;
}): string {
  if (archived) {
    return narrow
      ? 'Archived — unarchive to continue'
      : 'This chat is archived — unarchive it to continue.';
  }
  if (working) {
    if (narrow) {
      return 'Working — your message will queue…';
    }
    return team
      ? 'The team is working — your message will queue…'
      : 'Agent is working — your message will queue…';
  }
  if (team) {
    if (narrow) {
      return 'Message the team…';
    }
    return lead === null
      ? 'Message the team — it goes to the same trigger…'
      : `Message the team — it goes to ${lead}, who leads now…`;
  }
  return 'Message the agent…';
}

/** The hint while a card waits above the composer: the answer goes there, or the message moves on. */
export function questionWaitingPlaceholder(
  narrow: boolean,
  approval = false,
): string {
  if (narrow) {
    return 'Or write to move on…';
  }
  return approval
    ? 'Approve or deny above — or write to move on…'
    : 'Answer the question above — or write to move on…';
}
