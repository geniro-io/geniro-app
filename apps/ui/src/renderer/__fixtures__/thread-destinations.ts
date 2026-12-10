import type { ThreadReplySender } from '../chats/thread-reply';
import type { ThreadDestinations } from '../chats/thread-title';

/** The command center's destinations, doing nothing: a story's cards draw Open chat and Go to thread, and New popup at their top. */
export const STORY_DESTINATIONS: ThreadDestinations = {
  openChat: () => undefined,
  popOut: () => undefined,
  goToPage: () => undefined,
};

/** A Reply that lands at once, so a story's cards draw their Reply. */
export const STORY_REPLY_SENDER: ThreadReplySender = {
  send: () => Promise.resolve(),
  upload: (file) => Promise.resolve(`/tmp/${file.name}`),
};
