// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it } from 'vitest';

import {
  CardFooterLayoutProvider,
  TranscriptCardFooter,
} from './transcript-card';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

function footerOf(node: React.ReactNode): HTMLElement {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => root.render(node));
  const footer = container.querySelector<HTMLElement>(
    '[data-slot="transcript-card-footer"]',
  );
  if (footer === null) {
    throw new Error('no footer drawn');
  }
  act(() => root.unmount());
  container.remove();
  return footer;
}

describe('TranscriptCardFooter', () => {
  it('keeps the row layout outside the gallery, where a refusal sits at the far end', () => {
    const footer = footerOf(
      <TranscriptCardFooter>
        <button type="button">Approve</button>
      </TranscriptCardFooter>,
    );
    expect(footer.getAttribute('data-layout')).toBe('row');
    expect(footer.className).not.toContain('justify-center');
  });

  it('centres its actions, at the field height, in the gallery layout', () => {
    const footer = footerOf(
      <CardFooterLayoutProvider value="centred">
        <TranscriptCardFooter>
          <button type="button">Approve</button>
        </TranscriptCardFooter>
      </CardFooterLayoutProvider>,
    );
    expect(footer.getAttribute('data-layout')).toBe('centred');
    expect(footer.className).toContain('justify-center');
    expect(footer.className).toContain('[&_[data-slot=button]]:h-field');
  });
});
