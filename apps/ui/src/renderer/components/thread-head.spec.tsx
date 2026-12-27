// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  bareThreadIdentity,
  ThreadActionButton,
  ThreadFoot,
  ThreadHead,
} from './thread-head';
import { CardLayoutProvider } from './transcript-card';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('ThreadHead, compact', () => {
  const lineOf = (over: Partial<Parameters<typeof ThreadHead>[0]>) => {
    act(() =>
      root.render(
        <ThreadHead
          identity={{
            ...bareThreadIdentity('Peter Parker · Middle Engineer'),
            status: { attention: 'blocked', text: 'no answer' },
            agentLabel: 'Claude',
          }}
          slot="head"
          compact
          {...over}
        />,
      ),
    );
    const line = container.querySelector(
      '[data-slot="head-title"]',
    )!.parentElement!;
    return line.className.split(/\s+/);
  };

  it('moves labels with no room beside the title under it instead of cutting them', () => {
    expect(lineOf({})).toContain('flex-wrap');
    const labels = container.querySelector('[data-slot="head-labels"]')!;
    expect(labels.parentElement?.className.split(/\s+/)).toContain('flex-wrap');
    expect(labels.className).not.toContain('overflow-hidden');
  });

  it('keeps a head without labels on one line, its title cut before what follows it', () => {
    const suffix = <span data-slot="state" />;
    expect(lineOf({ showChips: false, titleSuffix: suffix })).not.toContain(
      'flex-wrap',
    );
  });
});

describe('ThreadActionButton', () => {
  function pressOf(
    layout: 'gallery' | 'chat',
    emphasis?: 'primary' | 'secondary' | 'quiet',
  ): HTMLButtonElement {
    act(() =>
      root.render(
        <CardLayoutProvider value={layout}>
          <ThreadActionButton
            slot="press"
            label="Archive Billing fixes"
            title="Archive"
            icon={<svg data-slot="press-icon" />}
            emphasis={emphasis}
            onClick={() => undefined}>
            Archive
          </ThreadActionButton>
        </CardLayoutProvider>,
      ),
    );
    return container.querySelector<HTMLButtonElement>('[data-slot="press"]')!;
  }

  it('draws every gallery press but the primary as its icon alone on a phone, and its words from sm up', () => {
    for (const emphasis of ['secondary', 'quiet'] as const) {
      const press = pressOf('gallery', emphasis);
      const icon = press.querySelector('[data-slot="press-icon"]');
      expect(icon?.parentElement?.className).toContain('sm:hidden');
      const words = [...press.querySelectorAll('span')].find(
        (span) => span.textContent === 'Archive',
      );
      expect(words?.className).toContain('max-sm:hidden');
      expect(press.className).toContain('max-sm:w-[44px]');
      expect(press.getAttribute('aria-label')).toBe('Archive Billing fixes');
    }
  });

  it('keeps the primary gallery press in words on a phone', () => {
    const press = pressOf('gallery', 'primary');
    expect(press.querySelector('[data-slot="press-icon"]')).toBeNull();
    expect(press.className).not.toContain('max-sm:w-[44px]');
    expect(press.textContent).toBe('Archive');
  });

  it('draws a small press as its icon alone where its foot is narrower than 480px', () => {
    act(() =>
      root.render(
        <ThreadFoot slot="card" at={null}>
          <ThreadActionButton
            slot="press"
            label="Reply to Billing fixes"
            title="Reply"
            icon={<svg data-slot="press-icon" />}
            onClick={() => undefined}>
            Reply
          </ThreadActionButton>
        </ThreadFoot>,
      ),
    );
    const foot = container.querySelector('[data-slot="card-foot"]')!;
    expect(foot.className).toContain('@container/foot');
    const press = container.querySelector('[data-slot="press"]')!;
    expect(press.querySelector('[data-slot="press-icon"]')).not.toBeNull();
    const words = [...press.querySelectorAll('span')].find(
      (span) => span.textContent === 'Reply',
    );
    expect(words?.className).toContain('@max-[480px]/foot:hidden');
    expect(press.getAttribute('aria-label')).toBe('Reply to Billing fixes');
  });

  it('draws its Inbox thread card form: stacked, the icon over its visible word, and block, a full-width press', () => {
    act(() =>
      root.render(
        <>
          <ThreadActionButton
            slot="stacked-press"
            label="Reply to Billing fixes"
            title="Reply"
            icon={<svg data-slot="press-icon" />}
            form="stacked"
            onClick={() => undefined}>
            Reply
          </ThreadActionButton>
          <ThreadActionButton
            slot="block-press"
            label="Reply to Billing fixes"
            title="Reply"
            icon={<svg data-slot="press-icon" />}
            form="block"
            onClick={() => undefined}>
            Reply
          </ThreadActionButton>
        </>,
      ),
    );
    const stacked = container.querySelector<HTMLButtonElement>(
      '[data-slot="stacked-press"]',
    )!;
    expect(stacked.dataset.form).toBe('stacked');
    expect(stacked.querySelector('[data-slot="press-icon"]')).not.toBeNull();
    expect(stacked.textContent).toBe('Reply');
    expect(stacked.querySelector('span')?.className).not.toContain('hidden');
    const block = container.querySelector<HTMLButtonElement>(
      '[data-slot="block-press"]',
    )!;
    expect(block.dataset.form).toBe('block');
    expect(block.className).toContain('w-full');
    expect(block.querySelector('[data-slot="press-icon"]')).not.toBeNull();
  });
});
