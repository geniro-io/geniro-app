import type { SubagentBlockEntry } from '../chats/transcript-groups';

/** One delegate's block with nothing measured, for a test to set what it states. */
export function subagentBlock(
  over: Partial<SubagentBlockEntry> = {},
): SubagentBlockEntry {
  return {
    type: 'subagent-block',
    id: 'toolu_x',
    createdAt: '2026-08-04T00:00:00.000Z',
    memberId: null,
    callId: null,
    kind: null,
    label: null,
    prompt: null,
    returned: true,
    backgroundOpen: null,
    backgroundOutcome: null,
    recoverable: false,
    processEnded: false,
    failed: false,
    result: null,
    resultIsOwn: true,
    model: null,
    durationMs: null,
    tokens: null,
    toolUses: null,
    costUsd: null,
    estimatedCostUsd: null,
    requests: null,
    contextTokens: null,
    inputTokens: null,
    outputTokens: null,
    cacheReadTokens: null,
    cacheCreationTokens: null,
    cumulative: false,
    messages: null,
    stepsUnavailableReason: null,
    lastRowAt: null,
    entries: [],
    ...over,
  };
}
