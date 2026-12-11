// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  ThreadActionButton,
  ThreadFoot,
  ThreadHead,
  type ThreadIdentity,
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

const IDENTITY: ThreadIdentity = {
  title: 'Billing fixes',
  face: {
    kind: 'member',
    name: 'Senior Engineer',
    avatar: null,
    colorKey: 'senior',
  },
  pullRequest: null,
  status: { attention: 'done', text: 'finished' },
  agentLabel: 'claude',
  isTeam: false,
  boardCard: null,
  project: 'PriceField',
  projectColor: 'orange',
};

function headOf(compact?: boolean): HTMLElement {
  act(() =>
    root.render(
      <ThreadHead identity={IDENTITY} slot="thread-head" compact={compact} />,
    ),
  );
  const head = container.querySelector<HTMLElement>(
    '[data-slot="thread-head-head"]',
  );
  if (head === null) {
    throw new Error('the head rendered nothing');
  }
  return head;
}

function partOf(head: HTMLElement, slot: string): HTMLElement {
  const part = head.querySelector<HTMLElement>(`[data-slot="${slot}"]`);
  if (part === null) {
    throw new Error(`no ${slot}`);
  }
  return part;
}

describe('ThreadHead', () => {
  it('draws a flag beside the live state as its glyph alone, its words the tooltip', () => {
    act(() =>
      root.render(
        <ThreadHead
          identity={{
            ...IDENTITY,
            status: {
              attention: 'working',
              text: 'Working',
              glyph: 'running',
              flag: 'beside',
            },
          }}
          slot="thread-head"
        />,
      ),
    );
    const flag = partOf(container, 'thread-head-flag');

    expect(flag.querySelector('svg')).not.toBeNull();
    expect(flag.textContent).toBe('Needs your decision');
    expect(flag.querySelector('.sr-only')!.textContent).toBe(
      'Needs your decision',
    );
    expect(flag.title).toBe('Needs your decision');
  });

  it('draws its labels on a line of their own under the title by default', () => {
    const head = headOf();

    const title = partOf(head, 'thread-head-title');
    const labels = partOf(head, 'thread-head-labels');
    expect(labels.parentElement).not.toBe(title.parentElement);
    expect(partOf(head, 'thread-head-face').dataset.size).toBe('md');
    expect(head.hasAttribute('data-compact')).toBe(false);
  });

  it('draws its labels on the title line when compact, with a small face', () => {
    const head = headOf(true);

    const title = partOf(head, 'thread-head-title');
    const labels = partOf(head, 'thread-head-labels');
    expect(labels.parentElement).toBe(title.parentElement);
    expect(partOf(head, 'thread-head-face').dataset.size).toBe('sm');
    expect(head.hasAttribute('data-compact')).toBe(true);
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

  it("stands as the sheet's filled press with no icon in a gallery footer when given an emphasis, the touch height on a phone", () => {
    const primary = pressOf('gallery', 'primary');
    expect(primary.dataset.emphasis).toBe('primary');
    expect(primary.className).toContain('bg-primary');
    expect(primary.className).toContain('h-control');
    expect(primary.className).toContain('max-sm:h-[44px]');
    expect(primary.querySelector('[data-slot="press-icon"]')).toBeNull();

    expect(pressOf('gallery', 'secondary').className).toContain('bg-accent');
    expect(pressOf('gallery', 'quiet').className).not.toContain('bg-accent');
  });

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

  it('draws a quiet press as a control-height square where its foot is narrower than 480px', () => {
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
    const press = container.querySelector<HTMLElement>('[data-slot="press"]')!;
    expect(press.className).toContain('@max-[480px]/foot:w-control');
    expect(press.className).toContain('@max-[480px]/foot:px-0');
    expect(press.className).not.toContain('@max-[480px]/foot:px-1.5');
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

  it('stays the small quiet press with its icon outside the gallery, or with no emphasis', () => {
    for (const press of [pressOf('chat', 'primary'), pressOf('gallery')]) {
      expect(press.dataset.emphasis).toBeUndefined();
      expect(press.className).not.toContain('bg-primary');
      expect(press.querySelector('[data-slot="press-icon"]')).not.toBeNull();
    }
  });

  it("takes a phone's touch height as the quiet press in the gallery, never in the chat", () => {
    expect(pressOf('gallery').className).toContain('max-sm:h-[44px]');
    expect(pressOf('chat', 'primary').className).not.toContain(
      'max-sm:h-[44px]',
    );
  });
});
