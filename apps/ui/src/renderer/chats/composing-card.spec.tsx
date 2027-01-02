// @vitest-environment jsdom
import { act } from 'react';
import { type Root } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';

import { renderTracked } from '../__tests__/mount-into-document';
import { ComposingCard, formatComposedBytes } from './composing-card';
import type { GeniroCardKind } from './geniro-tool';

const roots: Root[] = [];

const render = (node: React.ReactNode): HTMLElement =>
  renderTracked(roots, node);

afterEach(() => {
  act(() => {
    for (const root of roots.splice(0)) {
      root.unmount();
    }
  });
  document.body.replaceChildren();
});

const KINDS: GeniroCardKind[] = [
  'artifact',
  'chart',
  'metrics',
  'comparison',
  'gallery',
  'screenshot',
  'script',
  'patch',
  'plan',
  'team',
];

describe('ComposingCard', () => {
  it('draws a silhouette for every card kind', () => {
    // The kind is the whole reason this is worth building rather than a
    // spinner: the shape says what to expect, so a kind that fell through to
    // an empty box would be a placeholder claiming a card and drawing none.
    for (const kind of KINDS) {
      const container = render(<ComposingCard kind={kind} />);
      const card = container.querySelector('[data-slot="composing-card"]');
      expect(card?.getAttribute('data-kind')).toBe(kind);
      expect(card?.querySelectorAll('.skeleton-pulse').length).toBeGreaterThan(
        0,
      );
    }
  });

  it('draws no figure at all when nothing measured it', () => {
    // A zero here would be a figure nobody reported — the null-means-not-
    // measured rule every other reading on this surface follows.
    const container = render(<ComposingCard kind="chart" />);
    expect(container.querySelector('[data-slot="composing-bytes"]')).toBeNull();
  });
});

describe('formatComposedBytes', () => {
  it('counts bytes below a kilobyte, then kilobytes', () => {
    expect(formatComposedBytes(0)).toBe('0 B');
    expect(formatComposedBytes(840)).toBe('840 B');
    expect(formatComposedBytes(2048)).toBe('2.0 KB');
  });
});
