/**
 * What a caller is told when the window that stopped its calls reopens.
 *
 * Here rather than in the broker because it has two senders: the broker, which
 * delivers a promised continue through a live pass, and the executor, which
 * starts a pass to deliver one a daemon restart carried over — and the agent
 * must read the same words either way. `ownTurn`: the limit also stopped the
 * agent's own turn, which it picks back up.
 */
export function resetWakePrompt(
  resetsAt: string,
  calls: readonly { callId: string; callee: string }[],
  ownTurn = false,
): string {
  if (ownTurn && calls.length === 0) {
    return `[geniro] The usage limit that stopped your last turn has reset (it said "resets ${resetsAt}"). Carry on with the request that turn was answering, from where it stopped.`;
  }
  const lines = [
    ownTurn
      ? `[geniro] The usage limit that stopped your last turn and these calls has reset (it said "resets ${resetsAt}"):`
      : `[geniro] The usage limit that stopped these calls has reset (it said "resets ${resetsAt}"):`,
  ];
  if (ownTurn) {
    lines.push(
      '',
      '- Your own turn: carry on with the request it was answering, from where it stopped.',
    );
  }
  for (const call of calls) {
    lines.push(
      '',
      `- ${call.callee} in ${call.callId}. Its conversation survives: continue it now with call_agent(agent: "${call.callee}", thread: "${call.callId}", message: ...) — say what was still left to do.`,
    );
  }
  return lines.join('\n');
}

/** What a promised continue picks up, for a transcript row: `its turn`, `call-1, call-2`, or both. */
export function resetWakeSubject(
  callIds: readonly string[],
  ownTurn: boolean,
): string {
  return [...(ownTurn ? ['its turn'] : []), ...callIds].join(', ');
}
