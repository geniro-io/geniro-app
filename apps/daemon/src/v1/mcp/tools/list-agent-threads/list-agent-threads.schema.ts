/** `list_agent_threads`' one optional argument. */
export function listAgentThreadsSchema(): Record<string, unknown> {
  return {
    type: 'object',
    properties: {
      agent: {
        type: 'string',
        description:
          'Only your conversations with this member (its id or name). Omit to list them all.',
      },
    },
    additionalProperties: false,
  };
}
