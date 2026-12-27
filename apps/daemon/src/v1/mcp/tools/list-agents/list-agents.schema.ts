/** `list_agents`' one optional argument. */
export function listAgentsSchema(): Record<string, unknown> {
  return {
    type: 'object',
    properties: {
      query: {
        type: 'string',
        description:
          'Only agents whose handle, name or role holds these words. Omit to list them all.',
      },
    },
    additionalProperties: false,
  };
}
