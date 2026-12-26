import {
  AgentAskActionSchema,
  MAX_NOTIFY_MESSAGE_LENGTH,
} from '../../../agents/chat.types';

/** `notify_user`'s arguments. */
export function notifyUserSchema(): Record<string, unknown> {
  return {
    type: 'object',
    properties: {
      message: {
        type: 'string',
        description: `One sentence, at most ${MAX_NOTIFY_MESSAGE_LENGTH} characters, naming what the user themselves must decide, check, try or do, and where. Never a status report.`,
      },
      action: {
        type: 'string',
        enum: [...AgentAskActionSchema.options],
        description:
          'What the message asks for: "check", to look at it or try it; "merge", to merge the pull request. Leave it out for a plain decision.',
      },
    },
    required: ['message'],
  };
}
