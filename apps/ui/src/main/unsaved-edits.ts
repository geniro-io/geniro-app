import type { MessageBoxOptions } from 'electron';

import { IPC } from '../shared/contracts';
import {
  type FlushableWindow,
  type FlushReport,
  LineMeasurementFlush,
  windowTargets,
} from './line-measurement-flush';

/** How long a quit or a reload waits for the window to write its edits; past it the window goes unasked. */
export const SAVE_EDITS_TIMEOUT_MS = 10_000;

/** The one ask the app runs before a quit or a reload; the window's answer lands in it. */
export const unsavedEdits = new LineMeasurementFlush('save its edits');

export type Leaving = 'quit' | 'reload';

/**
 * Has the window write its edits, then answers whether it may go: at once when all
 * of them are on disk, else as `confirm` answers about the ones it names.
 */
export async function editsSettled(
  window: FlushableWindow | null,
  confirm: (unsaved: string[]) => Promise<boolean>,
  report: FlushReport,
  timeoutMs: number = SAVE_EDITS_TIMEOUT_MS,
): Promise<boolean> {
  const unsaved = await unsavedEdits.request(
    windowTargets(window === null ? [] : [window], IPC.onSaveEdits),
    report,
    timeoutMs,
  );
  return unsaved.length === 0 || confirm(unsaved);
}

/** The question over edits that could not be written; button 0 discards them. */
export function discardEditsQuestion(
  leaving: Leaving,
  unsaved: readonly string[],
): MessageBoxOptions {
  const verb = leaving === 'quit' ? 'Quit' : 'Reload';
  return {
    type: 'warning',
    buttons: [`${verb} Without Saving`, 'Keep Editing'],
    defaultId: 1,
    cancelId: 1,
    message: `${verb} without saving your changes?`,
    detail: `These changes could not be saved yet: ${unsaved.join(', ')}. If you ${verb.toLowerCase()} now, they are lost.`,
  };
}
