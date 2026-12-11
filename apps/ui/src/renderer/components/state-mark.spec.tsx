// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';

import { type MarkState, StateMark } from './state-mark';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

afterEach(() => {
  act(() => {
    root?.unmount();
  });
  container?.remove();
  root = null;
  container = null;
});

function render(state: MarkState, glyphOnly = false): HTMLElement {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root!.render(<StateMark state={state} glyphOnly={glyphOnly} />);
  });
  return container.querySelector<HTMLElement>('[data-slot="state-mark"]')!;
}

describe('StateMark', () => {
  it('draws the working glyph as the stepped spinner, in info, with a muted word', () => {
    const mark = render('working');
    const glyph = mark.querySelector('[data-slot="spinner"]');
    expect(glyph?.getAttribute('class')).toContain('text-info');
    expect(glyph?.getAttribute('class')).toContain('spinner-frames');
    expect(mark.querySelector('.animate-spin')).toBeNull();
    expect(mark.textContent).toBe('working');
    expect(mark.lastElementChild?.className).toContain('text-muted-foreground');
  });

  it('draws needs-you in attention for both its glyph and its word', () => {
    const mark = render('needs-you');
    expect(mark.querySelector('svg')?.getAttribute('class')).toContain(
      'text-attention',
    );
    expect(mark.textContent).toBe('needs you');
    expect(mark.lastElementChild?.className).toContain('text-attention');
  });

  it('tones completed in success, failed in destructive and stopped in hint', () => {
    expect(
      render('completed').querySelector('svg')?.getAttribute('class'),
    ).toContain('text-success');
    expect(
      render('failed').querySelector('svg')?.getAttribute('class'),
    ).toContain('text-destructive');
    expect(
      render('stopped').querySelector('svg')?.getAttribute('class'),
    ).toContain('text-hint');
  });

  it('never animates a state other than working', () => {
    for (const state of [
      'needs-you',
      'completed',
      'failed',
      'stopped',
    ] as const) {
      const mark = render(state);
      expect(mark.querySelector('svg')?.getAttribute('class')).not.toContain(
        'animate-spin',
      );
      expect(mark.querySelector('[data-slot="spinner"]')).toBeNull();
      act(() => root?.unmount());
      container?.remove();
    }
  });

  it('shows only the glyph when asked, and no word', () => {
    const mark = render('completed', true);
    expect(mark.querySelector('svg')).not.toBeNull();
    expect(mark.textContent).toBe('');
  });
});
