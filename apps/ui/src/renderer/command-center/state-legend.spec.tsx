// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { legendCounts, StateLegend } from './state-legend';

describe('legendCounts', () => {
  it('folds a gone-still and a finished thread into Quiet', () => {
    expect(
      legendCounts([
        'blocked',
        'question',
        'question',
        'working',
        'quiet',
        'inactive',
        'done',
      ]),
    ).toEqual({
      blocked: 1,
      question: 2,
      working: 1,
      quiet: 3,
    });
  });
});

describe('StateLegend', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (
      globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const items = (): HTMLElement[] => [
    ...container.querySelectorAll<HTMLElement>(
      '[data-slot="graph-legend-item"]',
    ),
  ];

  it('always draws the four states in order, an empty one with 0, so nothing moves as counts change', () => {
    act(() => root.render(<StateLegend attentions={['working', 'done']} />));

    expect(items().map((item) => item.textContent)).toEqual([
      'Blocked0',
      'Needs you0',
      'Working1',
      'Quiet1',
    ]);
  });
});

