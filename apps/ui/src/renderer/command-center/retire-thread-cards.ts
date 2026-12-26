import { moveStoredComposerDrafts } from '../chats/composer-draft-store';
import { moveStoredQueues } from '../chats/queued-message-store';

const THREAD_CARD_SCOPE = 'command-center-thread:';

const MAP_KEYS = [
  'commandCenter.nodePositions',
  'commandCenter.blockPositions',
  'commandCenter.blockOrders',
  'commandCenter.cardSizes',
  'commandCenter.threadWindowRect',
  'commandCenter.panelHeight',
];

/**
 * The command center's map is gone: what was typed or queued in a thread's
 * card on it goes to that thread's own box and queue, and the places it kept
 * are dropped. Runs before the chat screen reads its storage.
 */
export function retireThreadCards(): void {
  try {
    moveStoredComposerDrafts(THREAD_CARD_SCOPE);
    moveStoredQueues(THREAD_CARD_SCOPE, null);
    moveStoredQueues(`calls:${THREAD_CARD_SCOPE}`, 'calls');
    for (const key of MAP_KEYS) {
      localStorage.removeItem(key);
    }
  } catch (error) {
    console.error('could not move what the map held', error);
  }
}
