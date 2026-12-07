import { act } from 'react';

/**
 * Drives the model-and-settings chip the way a reader does: press the chip,
 * press the setting's row, then press the value. The chip's first level is one
 * row per setting; the second level holds the values that row opened.
 */

export function press(node: HTMLElement): void {
  act(() => {
    node.click();
  });
}

function must<T>(value: T | null, what: string): T {
  if (value === null) {
    throw new Error(`not on the page: ${what}`);
  }
  return value;
}

export function modelChip(): HTMLElement {
  return must(
    document.body.querySelector<HTMLElement>(
      '[aria-label="Model and its settings"]',
    ),
    'the model and its settings chip',
  );
}

export function openModelChip(): void {
  press(modelChip());
}

function firstLevel(): HTMLElement[] {
  const panel = document.body.querySelector<HTMLElement>('[role="listbox"]');
  return [...(panel?.querySelectorAll<HTMLElement>('[role="option"]') ?? [])];
}

function secondLevel(): HTMLElement[] {
  const child =
    document.body.querySelectorAll<HTMLElement>('[role="listbox"]')[1];
  return [...(child?.querySelectorAll<HTMLElement>('[role="option"]') ?? [])];
}

export function findSettingRow(name: string): HTMLElement | null {
  return (
    firstLevel().find(
      (row) => row.querySelector('span')?.textContent === name,
    ) ?? null
  );
}

export function settingRow(name: string): HTMLElement {
  return must(findSettingRow(name), `the “${name}” setting`);
}

export function findValueRow(name: string): HTMLElement | null {
  return (
    secondLevel().find(
      (row) =>
        row.querySelector('[data-slot="menu-item-label"]')?.textContent ===
        name,
    ) ?? null
  );
}

export function valueRow(name: string): HTMLElement {
  return must(findValueRow(name), `“${name}” under the setting`);
}

/** The text of every option the page holds open, at either level. */
export function pageOptionTexts(): string[] {
  return [
    ...document.body.querySelectorAll<HTMLElement>('[role="option"]'),
  ].map((row) => row.textContent?.trim() ?? '');
}
