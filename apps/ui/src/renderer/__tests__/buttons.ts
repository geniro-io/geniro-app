export function buttonNamed(el: ParentNode, name: string): HTMLButtonElement {
  const found = [...el.querySelectorAll('button')].find(
    (button) => button.textContent?.trim() === name,
  );
  if (!found) {
    throw new Error(`no button named ${name}`);
  }
  return found;
}

export function documentButton(text: string): HTMLButtonElement {
  const found = [...document.querySelectorAll('button')].find(
    (b) => b.textContent?.trim() === text,
  );
  if (!found) {
    throw new Error(`no button "${text}"`);
  }
  return found;
}

export function primaryButton(el: HTMLElement): HTMLButtonElement {
  const found = el.querySelector<HTMLButtonElement>(
    '[data-slot="split-button"] > button:first-child',
  );
  if (!found) {
    throw new Error('no primary action');
  }
  return found;
}

export function switchNamed(label: string): HTMLElement {
  const found = [
    ...document.querySelectorAll<HTMLElement>('[role="switch"]'),
  ].find((element) => element.getAttribute('aria-label') === label);
  if (found === undefined) {
    throw new Error(`no switch ${label}`);
  }
  return found;
}

/** What a reader sees on the card: its text, and each tooltip it carries. */
export function shownText(el: HTMLElement): string {
  const tips = [...el.querySelectorAll('[title]')].map(
    (node) => node.getAttribute('title') ?? '',
  );
  return [el.textContent ?? '', ...tips].join('\n');
}

export const buttonLabelled = (name: string): HTMLButtonElement | undefined =>
  [...document.querySelectorAll<HTMLButtonElement>('button')].find(
    (each) =>
      each.getAttribute('aria-label') === name ||
      each.textContent?.trim() === name,
  );

export const byLabel = <T extends HTMLElement>(label: string): T => {
  const node = [...document.querySelectorAll('label')].find(
    (candidate) => candidate.textContent === label,
  );
  return document.getElementById(node!.htmlFor) as T;
};
