// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useSecondNow } from '../components/use-second-tick';
import { PromptCacheNotice } from './prompt-cache-notice';

const NOW = Date.parse('2026-10-09T10:00:00.000Z');
const inMinutes = (minutes: number) =>
  new Date(NOW + minutes * 60_000).toISOString();

const roots: Root[] = [];

function render(node: React.ReactNode): {
  container: HTMLElement;
  rerender: (next: React.ReactNode) => void;
} {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  roots.push(root);
  act(() => {
    root.render(node);
  });
  return {
    container,
    rerender: (next) => {
      act(() => {
        root.render(next);
      });
    },
  };
}

function notice(container: HTMLElement): HTMLElement | null {
  return container.querySelector('[data-slot="prompt-cache-notice"]');
}

describe('PromptCacheNotice', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });
  afterEach(() => {
    act(() => {
      for (const root of roots.splice(0)) {
        root.unmount();
      }
    });
    document.body.replaceChildren();
    vi.useRealTimers();
  });

  it('closes, and comes back for the next cache', () => {
    const closed = inMinutes(-9);
    const { container, rerender } = render(
      <PromptCacheNotice expiresAt={closed} contextTokens={50_000} />,
    );

    const close = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Dismiss warning"]',
    );
    act(() => {
      close?.click();
    });
    expect(notice(container)).toBeNull();

    // The same expiry stays closed across a re-render (another chat and back)…
    rerender(<PromptCacheNotice expiresAt={closed} contextTokens={50_000} />);
    expect(notice(container)).toBeNull();

    // …while a new turn's expiry is a new cache to warn about.
    rerender(
      <PromptCacheNotice expiresAt={inMinutes(-1.5)} contextTokens={50_000} />,
    );
    expect(notice(container)).not.toBeNull();
  });

  it('draws nothing while the cache is warm, then counts down when it is due', () => {
    // An hour-long cache sleeps on ONE timer and wakes for the countdown —
    // which is what this observes: nothing at first, the countdown after.
    const { container } = render(
      <PromptCacheNotice expiresAt={inMinutes(30)} contextTokens={50_000} />,
    );
    expect(notice(container)).toBeNull();

    // The sleep ends at the countdown's start…
    act(() => {
      vi.advanceTimersByTime(28 * 60_000);
    });
    expect(notice(container)?.textContent).toContain(
      'Prompt cache expires in 2m 0s',
    );
    // …and from there it ticks every second (one `act` per tick, so React
    // commits and re-arms the next timer as a real clock would let it).
    for (let tick = 0; tick < 30; tick += 1) {
      act(() => {
        vi.advanceTimersByTime(1_000);
      });
    }
    expect(notice(container)?.textContent).toContain(
      'Prompt cache expires in 1m 30s',
    );
  });

  it('goes away when a new turn moves the expiry on', () => {
    const { container, rerender } = render(
      <PromptCacheNotice expiresAt={inMinutes(-5)} contextTokens={50_000} />,
    );
    expect(notice(container)).not.toBeNull();

    rerender(
      <PromptCacheNotice expiresAt={inMinutes(60)} contextTokens={50_000} />,
    );

    expect(notice(container)).toBeNull();
  });

  it('draws nothing for a run with no known expiry', () => {
    const { container } = render(
      <PromptCacheNotice expiresAt={null} contextTokens={50_000} />,
    );
    expect(notice(container)).toBeNull();
  });
});
