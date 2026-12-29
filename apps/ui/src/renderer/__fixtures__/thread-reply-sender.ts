import type { ThreadReplySender } from '../chats/thread-reply';

/** A Reply that lands at once, so a story's cards draw their Reply. */
export const STORY_REPLY_SENDER: ThreadReplySender = {
  send: () => Promise.resolve(),
  upload: (file) => Promise.resolve(`/tmp/${file.name}`),
};
