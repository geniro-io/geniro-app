export function isBusyButton(button: Element | null | undefined): boolean {
  return (
    button instanceof HTMLButtonElement &&
    button.getAttribute('aria-busy') === 'true' &&
    button.getAttribute('aria-disabled') === 'true' &&
    !button.disabled &&
    button.querySelector('[data-slot="spinner"]') !== null
  );
}

export function isHeldButton(button: Element | null | undefined): boolean {
  return (
    button instanceof HTMLButtonElement &&
    button.disabled &&
    !button.hasAttribute('aria-busy')
  );
}

export function isHeldClose(button: Element | null | undefined): boolean {
  return (
    button instanceof HTMLButtonElement &&
    button.getAttribute('aria-label') === 'Close' &&
    button.getAttribute('aria-disabled') === 'true' &&
    !button.disabled &&
    !button.hasAttribute('aria-busy') &&
    button.querySelector('[data-slot="spinner"]') === null
  );
}

export function unsettled<T = void>(): {
  promise: Promise<T>;
  settle: (value: T) => void;
} {
  let settle!: (value: T) => void;
  const promise = new Promise<T>((resolve) => {
    settle = resolve;
  });
  return { promise, settle };
}
