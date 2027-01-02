import { type LiveState } from '../chats/live-text';

export const liveState = (text: string): LiveState => ({
  text,
  thinkingTokens: null,
  thinkingText: null,
  thinkingSince: null,
  thinkingStretch: null,
  composingTool: null,
  composingBytes: null,
  contextTokens: null,
  contextWindowTokens: null,
  spentInputTokens: null,
  spentOutputTokens: null,
  spentCacheReadTokens: null,
  spentCostUsd: null,
});
