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
      monitoring: 0,
      quiet: 3,
    });
  });

  it('counts a thread on a monitor apart from the working ones', () => {
    expect(legendCounts(['working', 'monitoring', 'monitoring'])).toMatchObject(
      {
        working: 1,
        monitoring: 2,
      },
    );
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

  it('draws the On a monitor state only while a thread stands in it', () => {
    act(() => root.render(<StateLegend attentions={['working']} />));
    expect(items().map((item) => item.textContent)).not.toContain(
      'On a monitor0',
    );

    act(() =>
      root.render(<StateLegend attentions={['monitoring', 'monitoring']} />),
    );
    const monitor = items().find((item) =>
      item.textContent?.startsWith('On a monitor'),
    );
    expect(monitor?.textContent).toBe('On a monitor2');
    expect(monitor?.getAttribute('aria-label')).toBe('On a monitor 2');
  });

  it('drops the words but keeps the figure and the name for a screen reader when told to', () => {
    act(() =>
      root.render(<StateLegend attentions={['blocked']} words="hidden" />),
    );

    expect(items()[0]!.textContent).toBe('1');
    expect(items()[0]!.getAttribute('aria-label')).toBe('Blocked 1');
  });

  it('hides the words below the lg width only when they are kept for wide screens', () => {
    act(() => root.render(<StateLegend attentions={[]} words="wide" />));

    expect(items()[0]!.textContent).toBe('Blocked0');
    expect(items()[0]!.querySelector('.max-lg\\:hidden')?.textContent).toBe(
      'Blocked',
    );
  });
});
