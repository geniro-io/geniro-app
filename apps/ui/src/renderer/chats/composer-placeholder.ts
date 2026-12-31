/**
 * The open chat's composer placeholder. A phone gets the short form: its
 * field is 16px and narrow beside the ring, Send or Queue and Stop, and a
 * placeholder longer than one line wraps under itself.
 */
export function followUpPlaceholder({
  archived,
  working,
  team,
  narrow,
}: {
  archived: boolean;
  working: boolean;
  team: boolean;
  narrow: boolean;
}): string {
  if (archived) {
    return narrow
      ? 'Archived — unarchive to continue'
      : 'This chat is archived — unarchive it to continue.';
  }
  if (working) {
    if (narrow) {
      return 'Queue a message…';
    }
    return team
      ? 'The team is working — your message will queue…'
      : 'Agent is working — your message will queue…';
  }
  if (team) {
    return 'Message the team…';
  }
  return 'Message the agent…';
}

/** The hint while a card waits above the composer: a message is no answer to it, and goes out after one. */
export function questionWaitingPlaceholder(
  narrow: boolean,
  approval = false,
): string {
  if (narrow) {
    return 'After your answer…';
  }
  return approval
    ? 'Write a message — it goes after you allow it or not…'
    : 'Write a message — it goes after your answer…';
}
