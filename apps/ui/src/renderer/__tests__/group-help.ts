import { act } from 'react';
import { expect } from 'vitest';

/** A settings group's section, found by its title. */
export function groupSection(
  title: string,
  root: ParentNode = document,
): HTMLElement | null {
  return root.querySelector<HTMLElement>(
    `section[data-slot="settings-group"][aria-label="${title}"]`,
  );
}

/** The "?" a settings group draws after its title, or null when it has none. */
export function groupHelpButton(
  title: string,
  root: ParentNode = document,
): HTMLButtonElement | null {
  return (
    groupSection(title, root)?.querySelector<HTMLButtonElement>(
      `header button[aria-label="About ${title}"]`,
    ) ?? null
  );
}

/**
 * The group explains itself behind a "?" that a press opens and a second press
 * closes, and its title carries no tooltip of its own: the same words reach a
 * phone and the keyboard.
 */
export function expectGroupHelp(
  title: string,
  says: string | RegExp,
  root: ParentNode = document,
): void {
  const heading = groupSection(title, root)?.querySelector('h2');
  expect(heading?.textContent, `${title}: heading`).toBe(title);
  expect(heading?.hasAttribute('title'), `${title}: tooltip`).toBe(false);
  const help = groupHelpButton(title, root);
  expect(help, `${title}: "?"`).not.toBeNull();
  act(() => help!.click());
  const panel = document.body.querySelector('[data-slot="popover-panel"]');
  expect(panel?.textContent, `${title}: panel`).toMatch(says);
  act(() => help!.click());
  expect(
    document.body.querySelector('[data-slot="popover-panel"]'),
    `${title}: closed again`,
  ).toBeNull();
}
