// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  ATTENTION_CHIP_CLASS,
  ATTENTION_CHIP_HOVER_CLASS,
} from '../components/attention-chip';
import type { WaitReading } from './waiting';
import { WaitingStatus } from './waiting-status';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

function reading(runId: string, state: WaitReading['state']): WaitReading {
  return { runId, state, since: '2026-10-21T10:00:00.000Z' };
}

let root: Root | null = null;
let host: HTMLDivElement | null = null;

function render(
  readings: WaitReading[],
  onJump = vi.fn(),
  compact = false,
): HTMLDivElement {
  act(() => {
    root?.unmount();
  });
  host?.remove();
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => {
    root?.render(
      <WaitingStatus readings={readings} onJump={onJump} compact={compact} />,
    );
  });
  return host;
}

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
});

describe('WaitingStatus', () => {
  it('says one total of every wait on the user, in the attention colour, leaving working threads out', () => {
    const view = render([
      reading('a', 'unseen'),
      reading('b', 'asking'),
      reading('c', 'unseen'),
      reading('d', 'failed'),
      reading('e', 'working'),
    ]);

    expect(view.querySelector('[data-slot="waiting-total"]')?.textContent).toBe(
      '4 threads waiting',
    );
    const button = view.querySelector<HTMLButtonElement>(
      '[data-slot="waiting-status"]',
    );
    expect(
      ATTENTION_CHIP_CLASS.split(' ').every((name) =>
        button?.classList.contains(name),
      ),
    ).toBe(true);
    expect(button?.querySelector('svg')?.getAttribute('class')).toContain(
      'text-attention',
    );
  });

  it('hovers and focuses with the shared attention chip, not the title bar’s neutral hover', () => {
    const button = render([
      reading('a', 'asking'),
    ]).querySelector<HTMLButtonElement>('[data-slot="waiting-status"]');
    const classes = [...(button?.classList ?? [])];

    expect(ATTENTION_CHIP_HOVER_CLASS).toMatch(/^is-hover:bg-/);
    expect(classes).toContain(ATTENTION_CHIP_HOVER_CLASS);
    expect(classes).toContain('focus-outline');
    expect(classes.filter((name) => /(^|:|is-)hover:bg-/.test(name))).toEqual([
      ATTENTION_CHIP_HOVER_CLASS,
    ]);
  });

  it('keeps each state’s word in its name, and draws the ⇧⌘J keycap', () => {
    const view = render([
      reading('a', 'unseen'),
      reading('b', 'asking'),
      reading('c', 'unseen'),
    ]);
    const button = view.querySelector<HTMLButtonElement>(
      '[data-slot="waiting-status"]',
    );

    expect(button?.getAttribute('aria-label')).toBe(
      '1 asking, 2 unread — open the one that has waited longest (⇧⌘J)',
    );
    expect(button?.textContent).toContain('⇧⌘J');
  });

  it('says one thread waiting in the singular', () => {
    const view = render([reading('a', 'asking')]);

    expect(view.querySelector('[data-slot="waiting-total"]')?.textContent).toBe(
      '1 thread waiting',
    );
  });

  it('draws nothing while nothing waits, nor while only working threads exist', () => {
    expect(render([]).querySelector('[data-slot="waiting-status"]')).toBeNull();
    expect(
      render([reading('busy', 'working')]).querySelector(
        '[data-slot="waiting-status"]',
      ),
    ).toBeNull();
  });

  it('jumps on a press', () => {
    const onJump = vi.fn();
    const view = render([reading('a', 'failed')], onJump);
    act(() => {
      view
        .querySelector<HTMLButtonElement>('[data-slot="waiting-status"]')
        ?.click();
    });
    expect(onJump).toHaveBeenCalledTimes(1);
  });

  it('keeps the chord and the words off the phone header, which shows only the figure', () => {
    const view = render(
      [reading('a', 'asking'), reading('b', 'unseen')],
      vi.fn(),
      true,
    );
    const button = view.querySelector<HTMLButtonElement>(
      '[data-slot="waiting-status"]',
    );

    expect(view.querySelector('[data-slot="waiting-total"]')?.textContent).toBe(
      '2',
    );
    expect(button?.querySelector('kbd')).toBeNull();
    expect(button?.textContent).not.toContain('⇧⌘J');
    expect(button?.getAttribute('aria-label')).toBe(
      '1 asking, 1 unread — open the one that has waited longest',
    );
  });

  it('jumps on a press in the compact phone header too', () => {
    const onJump = vi.fn();
    const view = render([reading('a', 'failed')], onJump, true);
    act(() => {
      view
        .querySelector<HTMLButtonElement>('[data-slot="waiting-status"]')
        ?.click();
    });
    expect(onJump).toHaveBeenCalledTimes(1);
  });

  it('draws nothing in the compact header while nothing waits', () => {
    expect(
      render([reading('busy', 'working')], vi.fn(), true).querySelector(
        '[data-slot="waiting-status"]',
      ),
    ).toBeNull();
  });

  it('keeps the words and the chord in the title bar form', () => {
    const view = render([reading('a', 'asking'), reading('b', 'unseen')]);

    expect(view.querySelector('[data-slot="waiting-total"]')?.textContent).toBe(
      '2 threads waiting',
    );
    expect(
      view.querySelector('[data-slot="waiting-status"] kbd')?.textContent,
    ).toBe('⇧⌘J');
  });
});
