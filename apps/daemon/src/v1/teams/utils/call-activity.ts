import type { CallActivity, CallWait } from '../../agents/chat.types';
import { quotedCommand } from '../../agents/utils/command-text';
import { asRecord, asString } from '../../agents/utils/json-util';
import { toolActivityLabel } from '../../agents/utils/tool-activity-label';
import type { CalleeActivityWire } from '../teams.types';

/** How long a callee may print nothing, with no tool call open, before its call reads stalled. */
export const CALL_SILENCE_MS = 10 * 60_000;

/** The same window while one of its tool calls is open: a whole test run prints nothing. */
export const CALL_TOOL_SILENCE_MS = 30 * 60_000;

/**
 * The silence a callee's TURN is given before it is failed. Past
 * {@link CALL_TOOL_SILENCE_MS}, so a stalled call stands long enough to be
 * resumed or stopped rather than failing the moment it stalls.
 */
export const CALLEE_TURN_SILENCE_MS = 60 * 60_000;

/** One tool call as a phrase its caller may be shown: `running` its command line, masked and cut, else what it does. */
export function openToolLabel(
  name: string,
  input: unknown,
  hostServerName: string | null,
): string {
  const command = asString(asRecord(input)?.command);
  return command === null || command === ''
    ? toolActivityLabel(name, input, hostServerName)
    : `running ${quotedCommand(command)}`;
}

export function elapsedText(ms: number): string {
  const minutes = Math.max(0, Math.floor(ms / 60_000));
  if (minutes < 1) {
    return 'less than a minute';
  }
  const hours = Math.floor(minutes / 60);
  return hours === 0 ? `${minutes}m` : `${hours}h ${minutes % 60}m`;
}

/** The activity as a call tool's envelope carries it. */
export function calleeActivityWire(activity: CallActivity): CalleeActivityWire {
  return {
    state: activity.state,
    since: activity.since,
    ...(activity.doing === null ? {} : { doing: activity.doing }),
    ...(activity.waitsFor.length === 0
      ? {}
      : {
          waits_for: activity.waitsFor.map(({ kind, what, since, callId }) => ({
            kind,
            what,
            since,
            ...(callId === null ? {} : { call_id: callId }),
          })),
        }),
    last_output_at: activity.lastOutputAt,
  };
}

const WAIT_WORDS: Record<CallWait['kind'], (wait: CallWait) => string> = {
  monitor: ({ what }) => `its monitor "${what}"`,
  call: ({ what, callId }) => `${what} (${callId})`,
  question: () => 'an answer to its question',
  'user-question': () => "the user's answer to its question",
  approval: () => "the user's approval",
  'sub-agents': ({ what }) => what,
  commands: ({ what }) => what,
  'usage-limit': () => 'its usage limit to reset',
  terminal: () => 'the user to close the terminal its conversation is open in',
};

/** What a call's callee is doing, in one line its caller reads. */
export function calleeActivityText(
  callee: string,
  activity: CallActivity,
  now: number,
): string {
  const spent = elapsedText(now - Date.parse(activity.since));
  switch (activity.state) {
    case 'queued':
      return `${callee} has not started yet: the run is at its limit of agents working at once.`;
    case 'working':
      return activity.doing === null
        ? `${callee} is working.`
        : `${callee} is working, ${activity.doing}.`;
    case 'waiting': {
      const waits = activity.waitsFor
        .map((wait) => WAIT_WORDS[wait.kind](wait))
        .join(', ');
      return `${callee} is waiting for ${waits} (${spent} so far). It is not stuck: the call stays open and it goes on by itself when that arrives.`;
    }
    case 'stalled':
      return `${callee} has produced nothing for ${spent}${activity.doing === null ? '' : `, while ${activity.doing}`}.`;
  }
}

/** What a caller is told, once, when one of its calls stalls. */
export function stalledCallPrompt(
  callId: string,
  callee: string,
  activity: CallActivity,
  now: number,
): string {
  return (
    `[geniro] ${callId} has stalled. ${calleeActivityText(callee, activity, now)} Nothing has been cancelled. ` +
    `To go on with it, stop it with cancel_agent(call_id: '${callId}', reason) and then continue the same conversation with call_agent(thread: '${callId}'), asking ${callee} to check what is already done. ` +
    `If you know it only needs more time, leave it: you are told when it finishes.`
  );
}

/** What a resumed callee's next turn opens with. */
export function callResumedPrompt(silentFor: string): string {
  return (
    `[geniro] The user resumed this call: your process had produced nothing for ${silentFor}, so it was stopped and this conversation continues. ` +
    `What you were running when it stopped did not finish. Check what is already done, then go on with the work. ` +
    `If a command hung, do not run it again the same way: give it a time limit or run it in the background.`
  );
}

/** Said last in that turn's prompt, since its reply is the call's answer. */
export const CALL_RESUMED_NOTE =
  '[geniro] You are still answering the same call: the reply you end this turn with is its result.';
