import type { InspectorTab } from './thread-inspector';
import { writeThreadFlag } from './thread-ui-memory';

/**
 * The thread inspector's shut state — remembered PER THREAD (`thread-ui-memory.ts`),
 * so closing it in one conversation leaves the others as they were. The key keeps
 * its name from the agents panel it replaced: a stored `true` means shut, `false`
 * means open, and a thread that never set it is shut.
 */
export const AGENTS_PANEL_COLLAPSED_FLAG = 'agents-panel:collapsed';

/**
 * The inspector's tab, one flag per tab: the one set `true` is the tab shown.
 * Timeline keeps the key of the Progress tab it replaced, so a thread left on
 * Progress opens on Timeline.
 */
export function inspectorTabFlag(tab: InspectorTab): string {
  return `inspector:tab:${tab === 'timeline' ? 'progress' : tab}`;
}

/** Every tab of the inspector, in its strip's order. */
export const INSPECTOR_TABS: readonly InspectorTab[] = [
  'agents',
  'timeline',
  'pulls',
  'notes',
  'plugins',
];

/** Every flag that says whether the inspector is open and on which tab. */
export const INSPECTOR_FLAGS: readonly string[] = [
  AGENTS_PANEL_COLLAPSED_FLAG,
  ...INSPECTOR_TABS.map(inspectorTabFlag),
];

/** The "Merged & closed" fold under the thread's own pull requests. */
export const THREAD_PULL_REQUESTS_SETTLED_FLAG =
  'agents-panel:pull-requests-settled-open';

/**
 * Show the whole list of this thread's pull requests — in the inspector's
 * Pull requests tab, which is the surface that can hold thirty-one of them.
 *
 * Called from the shelf above the composer, where only the current one is
 * drawn. It opens the inspector and its settled fold as well, on purpose: most
 * of what a finished thread opened is merged, so a panel revealed with its
 * settled group still shut would answer "all of them" with an empty section.
 *
 * A null run is a shelf drawn outside a thread, where there is no inspector to open.
 */
export function revealThreadPullRequests(runId: string | null): void {
  if (runId === null) {
    return;
  }
  revealInspectorTab(runId, 'pulls');
  writeThreadFlag(runId, THREAD_PULL_REQUESTS_SETTLED_FLAG, true);
}

/**
 * Show every workflow this thread launched — in the inspector's Agents tab, for
 * the reason above: the shelf is one line and names the one that is running.
 */
export function revealWorkflows(runId: string | null): void {
  revealAgentsPanel(runId);
}

/**
 * Open the thread inspector on a tab — where the shelf's chips and the notes
 * and progress openers send a reader for the whole of what they preview.
 * Opening it also unfolds it, so a reader is never sent to a shut panel.
 *
 * A null run is a surface drawn outside a thread, where there is no inspector.
 */
export function revealInspectorTab(
  runId: string | null,
  tab: InspectorTab,
): void {
  if (runId === null) {
    return;
  }
  setInspectorOpen(runId, true);
  for (const item of INSPECTOR_TABS) {
    writeThreadFlag(runId, inspectorTabFlag(item), item === tab);
  }
}

/** Open the inspector on its Agents tab, as `revealInspectorTab` does. */
export function revealAgentsPanel(
  runId: string | null,
  tab: InspectorTab = 'agents',
): void {
  revealInspectorTab(runId, tab);
}

/** Open or shut the thread inspector, leaving its tab as it was. */
export function setInspectorOpen(runId: string, open: boolean): void {
  writeThreadFlag(runId, AGENTS_PANEL_COLLAPSED_FLAG, !open);
}
