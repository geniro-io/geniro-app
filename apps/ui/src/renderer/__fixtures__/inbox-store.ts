import {
  createInboxStore,
  EMPTY_INBOX,
  type InboxStore,
  type InboxView,
} from '../command-center/inbox-store';
import type { AttentionCounts } from '../command-center/use-attention-cards';

export type InboxViewOverrides = Partial<Omit<InboxView, 'counts'>> & {
  counts?: Partial<AttentionCounts>;
};

/** A read Inbox holding `overrides`, for a story or a spec that draws one. */
export function inboxViewOf(overrides: InboxViewOverrides = {}): InboxView {
  const { loaded = true, failure = null } = overrides;
  return {
    ...EMPTY_INBOX,
    loaded,
    counted: loaded && failure === null,
    ...overrides,
    counts: { ...EMPTY_INBOX.counts, ...overrides.counts },
  };
}

export function inboxStoreOf(overrides: InboxViewOverrides = {}): InboxStore {
  const store = createInboxStore();
  store.view.set(inboxViewOf(overrides));
  return store;
}
