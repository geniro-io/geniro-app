import { useSyncExternalStore } from 'react';

import type { ChatsSplit, SplitState } from './chats-split';

export function useSplitState(split: ChatsSplit): SplitState {
  return useSyncExternalStore(split.subscribe, split.get);
}
