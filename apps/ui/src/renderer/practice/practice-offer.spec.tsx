// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { NoticeHost, NoticeHostProvider } from '../components/action-notice';
import { PRACTICE_OFFER_LATER, PracticeOffer } from './practice-offer';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

async function mount(
  props: Partial<Parameters<typeof PracticeOffer>[0]> = {},
): Promise<{ onStart: () => void; onDismiss: () => void }> {
  const onStart = props.onStart ?? vi.fn();
  const onDismiss = props.onDismiss ?? vi.fn();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root?.render(
      <NoticeHostProvider>
        <PracticeOffer
          busy={props.busy ?? false}
          error={props.error ?? null}
          onStart={onStart}
          onDismiss={onDismiss}
        />
        <NoticeHost />
      </NoticeHostProvider>,
    );
  });
  return { onStart, onDismiss };
}

function button(name: string): HTMLButtonElement {
  return [...container!.querySelectorAll('button')].find(
    (item) =>
      item.textContent?.trim() === name ||
      item.getAttribute('aria-label') === name,
  )!;
}

function press(name: string): Promise<void> {
  return act(async () => {
    button(name).dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });
}

function notice(): string | null {
  return (
    container!.querySelector('[data-slot="action-notice-title"]')
      ?.textContent ?? null
  );
}

afterEach(async () => {
  await act(async () => root?.unmount());
  root = null;
  container?.remove();
});

describe('PracticeOffer', () => {
  it('names what the practice is and how long it takes', async () => {
    await mount();
    const card = container!.querySelector('[data-slot="practice-offer"]');
    expect(card?.getAttribute('aria-label')).toBe('Learn by doing');
    expect(card?.textContent).toContain('New: learn Geniro by doing');
    expect(card?.textContent).toContain(
      'Seven short steps on sample threads and a sample project. About 7 minutes.',
    );
  });

  it('keeps its title whole and gives a phone width only Not now to put it away', async () => {
    await mount();
    const title = container!.querySelector(
      '[data-slot="practice-offer-title"]',
    )!;
    expect(title.classList).toContain('shrink-0');
    expect(title.classList).toContain('whitespace-nowrap');
    expect(title.classList).not.toContain('truncate');
    expect(button('Dismiss').classList).toContain('max-sm:hidden');
    expect(button('Not now').classList).not.toContain('max-sm:hidden');
  });

  it('starts the practice from Start and leaves the notice alone', async () => {
    const { onStart, onDismiss } = await mount();
    await press('Start');
    expect(onStart).toHaveBeenCalledTimes(1);
    expect(onDismiss).not.toHaveBeenCalled();
    expect(notice()).toBeNull();
  });

  it.each(['Not now', 'Dismiss'])(
    'answers %s by dismissing and saying where to find it later',
    async (name) => {
      const { onStart, onDismiss } = await mount();
      await press(name);
      expect(onDismiss).toHaveBeenCalledTimes(1);
      expect(onStart).not.toHaveBeenCalled();
      expect(notice()).toBe(PRACTICE_OFFER_LATER);
    },
  );

  it('holds Not now and Dismiss while the practice is starting', async () => {
    await mount({ busy: true });
    expect(button('Not now').disabled).toBe(true);
    expect(button('Dismiss').disabled).toBe(true);
  });

  it('shows why a start failed', async () => {
    await mount({
      error: 'Connect an agent first: the sample threads need one.',
    });
    expect(container!.querySelector('[role="alert"]')?.textContent).toBe(
      'Connect an agent first: the sample threads need one.',
    );
  });
});
