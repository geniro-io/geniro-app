import { MAX_NOTIFY_MESSAGE_LENGTH } from '../../../agents/chat.types';

/** `notify_user`'s arguments. */
export function notifyUserSchema(): Record<string, unknown> {
  return {
    type: 'object',
    properties: {
      message: {
        type: 'string',
        description: `One sentence, at most ${MAX_NOTIFY_MESSAGE_LENGTH} characters, naming what the user themselves must decide, check, try or do, and where. Never a status report.`,
      },
    },
    required: ['message'],
  };
}
