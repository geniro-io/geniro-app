import { act } from 'react';

function optionLabel(option: HTMLElement): string {
  return (
    (
      option.querySelector('[data-slot="menu-item-label"]') ?? option
    ).textContent?.trim() ?? ''
  );
}

function optionsOf(): HTMLElement[] {
  return [
    ...document.querySelectorAll<HTMLElement>(
      '[role="listbox"] [role="option"]',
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
