// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it } from 'vitest';

import {
  CardAge,
  CardLayoutProvider,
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
  it('keeps the chat layout outside the gallery, where a refusal sits at the far end', () => {
    const footer = footerOf(
      <TranscriptCardFooter>
        <button type="button">Approve</button>
      </TranscriptCardFooter>,
    );
    expect(footer.getAttribute('data-layout')).toBe('chat');
    expect(footer.className).not.toContain('justify-center');
  });

  it('centres its actions, at the field height, in the gallery layout', () => {
    const footer = footerOf(
      <CardLayoutProvider value="gallery">
        <TranscriptCardFooter>
          <button type="button">Approve</button>
        </TranscriptCardFooter>
      </CardLayoutProvider>,
    );
    expect(footer.getAttribute('data-layout')).toBe('gallery');
    expect(footer.className).toContain('justify-center');
    expect(footer.className).toContain('[&_[data-slot=button]]:h-field');
  });

  it('draws the age as a centred line only in the gallery', () => {
    const chat = footerOf(
      <TranscriptCardFooter>
        <CardAge>4h</CardAge>
      </TranscriptCardFooter>,
    );
    expect(chat.querySelector('[data-slot="transcript-card-age"]')).toBeNull();
    const gallery = footerOf(
      <CardLayoutProvider value="gallery">
        <TranscriptCardFooter>
          <CardAge>4h</CardAge>
        </TranscriptCardFooter>
      </CardLayoutProvider>,
    );
    expect(
      gallery.querySelector('[data-slot="transcript-card-age"]')?.textContent,
    ).toBe('4h');
  });
});
