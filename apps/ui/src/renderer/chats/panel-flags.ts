import { writeThreadFlag } from './thread-ui-memory';

/** What the Details show: the list itself, or the page one of its rows opens. */
export type InspectorView =
  | 'list'
  | 'steps'
  | 'pulls'
  | 'pages'
  | 'agents'
  | 'helpers'
  | 'goals'
  | 'history'
  | 'notes'
  | 'commands'
  | 'watching'
  | 'messages'
  | 'place'
  | 'plugins';

/**
 * The thread inspector's shut state — remembered PER THREAD (`thread-ui-memory.ts`),
 * so closing it in one conversation leaves the others as they were. The key keeps
 * its name from the agents panel it replaced: a stored `true` means shut, `false`
 * means open, and a thread that never set it is shut.
 */
export const AGENTS_PANEL_COLLAPSED_FLAG = 'agents-panel:collapsed';

/** The keys of the tabs the views took over, so a thread left on one opens on its view. */
const TAB_KEYS: Partial<Record<InspectorView, string>> = {
  list: 'agents',
  agents: 'members',
  history: 'progress',
};

/** The view the Details show, one flag per view: the one set `true` is shown. */
export function inspectorViewFlag(view: InspectorView): string {
  return `inspector:tab:${TAB_KEYS[view] ?? view}`;
}

/** The one agent or plugin its view is open on. */
export function inspectorItemFlag(
  view: 'agents' | 'plugins',
  item: string,
): string {
  return `inspector:${view}:${item}`;
}

export const INSPECTOR_VIEWS: readonly InspectorView[] = [
  'list',
  'steps',
  'pulls',
  'pages',
  'agents',
  'helpers',
  'goals',
  'history',
  'notes',
  'commands',
  'watching',
  'messages',
  'place',
  'plugins',
];

/** Every flag that says whether the inspector is open and on which view. */
export const INSPECTOR_FLAGS: readonly string[] = [
  AGENTS_PANEL_COLLAPSED_FLAG,
  ...INSPECTOR_VIEWS.map(inspectorViewFlag),
];

/** The "Merged & closed" fold under the thread's own pull requests. */
export const THREAD_PULL_REQUESTS_SETTLED_FLAG =
  'agents-panel:pull-requests-settled-open';

/**
 * Show the whole list of this thread's pull requests — in the Details'
 * Pull requests page, which is the surface that can hold thirty-one of them.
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
  revealInspectorView(runId, 'pulls');
  writeThreadFlag(runId, THREAD_PULL_REQUESTS_SETTLED_FLAG, true);
}

/**
 * Open the Details on a view — where the shelf's chips and the notes and
 * history openers send a reader for the whole of what they preview. Opening it
 * also unfolds it, so a reader is never sent to a shut panel.
 *
 * A null run is a surface drawn outside a thread, where there is no inspector.
 */
export function revealInspectorView(
  runId: string | null,
  view: InspectorView,
): void {
  if (runId === null) {
    return;
  }
  setInspectorOpen(runId, true);
  for (const item of INSPECTOR_VIEWS) {
    writeThreadFlag(runId, inspectorViewFlag(item), item === view);
  }
}

/** Remember which of `items` the agents' or the plugins' view is open on; null for their list. */
export function setInspectorItem(
  runId: string,
  view: 'agents' | 'plugins',
  items: readonly string[],
  item: string | null,
): void {
  for (const each of items) {
    writeThreadFlag(runId, inspectorItemFlag(view, each), each === item);
  }
}

/** Open or shut the thread inspector, leaving its view as it was. */
export function setInspectorOpen(runId: string, open: boolean): void {
  writeThreadFlag(runId, AGENTS_PANEL_COLLAPSED_FLAG, !open);
}
