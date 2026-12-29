import type { AgentEvent } from '../../adapter.types';
import { CloudApiError } from '../cloud-agents.client';

/** Why a turn in a vendor's cloud could not be run, with what the user can do about it. */
export function cloudErrorEvent(error: unknown, vendor: string): AgentEvent {
  if (!(error instanceof CloudApiError)) {
    return {
      type: 'error',
      message: error instanceof Error ? error.message : String(error),
    };
  }
  return {
    type: 'error',
    message: sentenceOf(error, vendor),
    detail: {
      cliMessage: error.message,
      ...(error.code === null ? {} : { code: error.code }),
      ...(error.status === 0 ? {} : { httpStatus: error.status }),
    },
  };
}

function sentenceOf(
  { status, code, message }: CloudApiError,
  vendor: string,
): string {
  if (code === 'no_key') {
    return `${vendor}’s cloud needs an API key. Add it in Settings → Agent apps.`;
  }
  if (status === 401) {
    return `${vendor} did not accept the API key. Change it in Settings → Agent apps.`;
  }
  if (status === 429) {
    return `${vendor} takes no more requests for now. Try again in a minute.`;
  }
  if (status === 409) {
    return `The agent is still working in ${vendor}. Try again when it is done.`;
  }
  if (status === 400 && code !== 'validation_error') {
    // The vendor refuses at its limit of agents with the same status as any bad request.
    return `${vendor} did not start the agent: ${message}. At the limit of agents at once, a place is free about 10 minutes after one of them ends.`;
  }
  return `${vendor} refused: ${message}`;
}
