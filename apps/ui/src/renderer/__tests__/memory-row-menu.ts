import { pressRowMenuItem, rowMenuLabels } from './row-menu';

function actionsTriggerOf(row: HTMLElement): HTMLButtonElement | null {
  return row.querySelector<HTMLButtonElement>(
    'button[aria-label^="Actions for"]',
  );
}

/** The labels a memory row's ⋯ menu offers, read by opening and closing it. */
export async function memoryRowActions(row: HTMLElement): Promise<string[]> {
  const trigger = actionsTriggerOf(row);
  return trigger ? rowMenuLabels(trigger) : [];
}

/** Open a memory row's ⋯ menu and press the entry labelled `label`. */
export async function pressMemoryRowAction(
  row: HTMLElement,
  label: string,
): Promise<void> {
  const trigger = actionsTriggerOf(row);
  if (!trigger) {
    throw new Error('the row has no actions menu');
  }
  await pressRowMenuItem(trigger, label);
}
