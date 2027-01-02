import {
  HOST_BROWSER_SCREENSHOT_TOOL,
  HOST_BROWSER_TABS_TOOL,
} from '../../../agents/chat.types';

/** What a model reads about `browser_set_width`. */
export function browserSetWidthInstructions(): string {
  return (
    `Hold a tab's page at a width: \`phone\` (390 px, as a phone with touch: a click is then a tap), \`desktop\` (1280 px) or \`pane\` (the width of the browser pane again). ` +
    `It stays until you or the user change it, also for the user, who sees the same page, so you can walk through the layout of that width: click, type, scroll and take screenshots in it. ` +
    `Use it when a page must be checked or used in its mobile or its wide layout, and put the tab back to \`pane\` once you are done. ` +
    `Do NOT use it for one picture at another size (pass \`width\` to ${HOST_BROWSER_SCREENSHOT_TOOL}). ${HOST_BROWSER_TABS_TOOL} says which tabs are held.`
  );
}
