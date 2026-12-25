const SHRINK = 'interactive-widget=resizes-content';

/**
 * Asks the browser to shrink the page for its on-screen keyboard, as Android
 * does well. Never asked of iOS: it honours the key since 27.3, bumps the page
 * and leaves the field behind the keyboard, while its own way of laying the
 * keyboard over the page is what `use-visible-viewport.ts` follows.
 */
export function shrinkPageForKeyboard(): void {
  const viewport = document.querySelector<HTMLMetaElement>(
    'meta[name="viewport"]',
  );
  const ios = globalThis.CSS?.supports?.('-webkit-touch-callout', 'none');
  if (viewport !== null && ios !== true) {
    viewport.content += `, ${SHRINK}`;
  }
}
