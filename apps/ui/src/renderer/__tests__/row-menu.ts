import { act } from 'react';

function optionLabel(option: HTMLElement): string {
  const sheetLabel = option.matches('[role^="menuitem"]')
    ? [...option.querySelectorAll('span')].find(
        (span) => span.children.length === 0 && span.textContent !== '',
      )
    : null;
  return (
    (
      option.querySelector('[data-slot="menu-item-label"]') ??
      sheetLabel ??
      option
    ).textContent?.trim() ?? ''
  );
}

/** A menu's rows on a wide screen, and a sheet's on a phone while it is open. */
function optionsOf(): HTMLElement[] {
  return [
    ...document.querySelectorAll<HTMLElement>(
      '[role="listbox"] [role="option"], [data-slot="bottom-sheet"][data-state="open"] [role="menu"] [role^="menuitem"]',
    ),
  ];
}

/** The labels a row's ⋯ menu offers, read by opening and closing it. */
export async function rowMenuLabels(trigger: HTMLElement): Promise<string[]> {
  await act(async () => {
    trigger.click();
  });
  const labels = optionsOf().map(optionLabel);
  await act(async () => {
    trigger.click();
  });
  return labels;
}

/** Open a row's ⋯ menu and press the entry labelled `label`. */
export async function pressRowMenuItem(
  trigger: HTMLElement,
  label: string,
): Promise<void> {
  await act(async () => {
    trigger.click();
  });
  const option = optionsOf().find(
    (candidate) => optionLabel(candidate) === label,
  );
  if (!option) {
    throw new Error(`no "${label}" in the row's menu`);
  }
  await act(async () => {
    option.click();
  });
}
