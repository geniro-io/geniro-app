import {
  HOST_BROWSER_EVALUATE_TOOL,
  HOST_BROWSER_SNAPSHOT_TOOL,
} from '../../../agents/chat.types';
import {
  BROWSER_WAIT_DEFAULT_MS,
  BROWSER_WAIT_MAX_MS,
} from '../../../browser/browser.types';
import { UNTRUSTED } from '../browser-shared/browser-instructions';

/** What a model reads about `browser_wait_for`. */
export function browserWaitForInstructions(): string {
  return (
    `Wait until a tab's page shows something: \`text\` appears, \`gone\` text disappears, or a JavaScript \`expression\` is truthy (several given must all hold at once). ` +
    `Use it when a page still has to change (after a click or a navigation, or while a server or the user is still working), instead of a timer or a polling loop in ${HOST_BROWSER_EVALUATE_TOOL}, which the browser ends after 18 s. Do NOT use it to read what is there now: that is ${HOST_BROWSER_SNAPSHOT_TOOL}. ` +
    `It answers as soon as the condition holds and says how long that took. When it does not hold within \`timeout_ms\` (${BROWSER_WAIT_DEFAULT_MS / 1000} s by default, at most ${BROWSER_WAIT_MAX_MS / 1000} s) it answers "Not met" with the tab's address and title: an ordinary answer, not an error, so look at the page and decide what to do. ` +
    `While it waits the tab takes no other browser call. Text is matched against the page's visible text, not the contents of its frames. ${UNTRUSTED}`
  );
}
