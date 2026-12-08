// @vitest-environment jsdom
import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { SaveState, type SaveStateKind } from './save-state';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = null;
  container = null;
});

function mount(element: ReactElement): HTMLDivElement {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root!.render(element);
  });
  return container;
}

function cells(host: HTMLElement): HTMLElement[] {
  return Array.from(
    host.querySelectorAll<HTMLElement>('[data-slot="save-state"] > span'),
  );
}

function activeCell(host: HTMLElement): HTMLElement {
  const active = cells(host).filter((cell) => !cell.hasAttribute('inert'));
  expect(active).toHaveLength(1);
  return active[0]!;
}

describe('SaveState', () => {
  it.each<[SaveStateKind, string]>([
    ['saved', 'Saved'],
    ['saving', 'Saving…'],
  ])('shows only the words of %s, with no button', (state, words) => {
    const host = mount(<SaveState state={state} />);
    const active = activeCell(host);
    expect(active.textContent).toBe(words);
    expect(active.querySelector('button')).toBeNull();
    expect(active.className).toContain('text-hint');
    expect(cells(host)).toHaveLength(2);
    expect(
      cells(host).filter((cell) => cell.hasAttribute('inert')),
    ).toHaveLength(1);
  });

  it('shows Not saved with a Retry button that calls onRetry', () => {
    const onRetry = vi.fn();
    const host = mount(<SaveState state="error" onRetry={onRetry} />);
    const active = activeCell(host);
    expect(active.textContent).toBe('Not savedRetry');
    expect(active.querySelector('svg')).not.toBeNull();
    expect(active.className).toContain('text-attention');
    act(() => {
      active.querySelector('button')!.click();
    });
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('names why the edit was not saved after a dash when given a reason', () => {
    const host = mount(
      <SaveState state="error" errorReason="the settings file is read-only" />,
    );
    expect(activeCell(host).textContent).toBe(
      'Not saved — the settings file is read-onlyRetry',
    );
  });

  it('gives the Changed elsewhere words their whole text as a tooltip, for a label that gives way', () => {
    const host = mount(
      <SaveState
        state="changed-elsewhere"
        elsewhereLabel="Changed elsewhere — your edits are not saved"
        onReload={vi.fn()}
      />,
    );
    const label = activeCell(host).querySelector<HTMLElement>('span[title]');
    expect(label?.textContent).toBe(
      'Changed elsewhere — your edits are not saved',
    );
    expect(label?.getAttribute('title')).toBe(
      'Changed elsewhere — your edits are not saved',
    );
  });

  it('does not shrink on a desktop, so the page title beside it gives way first', () => {
    const host = mount(<SaveState state="saved" />);
    const root = host.querySelector<HTMLElement>('[data-slot="save-state"]');
    expect(root?.className).toContain('shrink-0');
    expect(root?.className).toContain('max-sm:shrink');
  });

  it('shows Changed elsewhere with a Reload button that calls onReload', () => {
    const onReload = vi.fn();
    const host = mount(
      <SaveState state="changed-elsewhere" onReload={onReload} />,
    );
    const active = activeCell(host);
    expect(active.textContent).toBe('Changed elsewhereReload');
    expect(active.querySelector('svg')).not.toBeNull();
    expect(active.className).toContain('text-attention');
    act(() => {
      active.querySelector('button')!.click();
    });
    expect(onReload).toHaveBeenCalledTimes(1);
  });

  it('names the chat that holds autosave and opens it from Open chat', () => {
    const onOpenChat = vi.fn();
    const host = mount(
      <SaveState
        state="chat-working"
        chatWorkingLabel="The builder chat is changing this team"
        onOpenChat={onOpenChat}
      />,
    );
    const active = activeCell(host);
    expect(active.textContent).toBe(
      'The builder chat is changing this teamOpen chat',
    );
    act(() => {
      active.querySelector('button')!.click();
    });
    expect(onOpenChat).toHaveBeenCalledTimes(1);
  });

  it('draws the chat state without a button when nothing can open the chat', () => {
    const host = mount(<SaveState state="chat-working" />);
    expect(activeCell(host).querySelector('button')).toBeNull();
  });

  it('takes the page’s own words for a change made elsewhere', () => {
    const host = mount(
      <SaveState
        state="changed-elsewhere"
        elsewhereLabel="Changed elsewhere — your edits are not saved"
      />,
    );
    expect(activeCell(host).textContent).toBe(
      'Changed elsewhere — your edits are not savedReload',
    );
  });

  it('keeps Saved and Saving… in one grid cell, so the box keeps the wider one’s width', () => {
    const host = mount(<SaveState state="saved" />);
    const all = cells(host);
    expect(all).toHaveLength(2);
    for (const cell of all) {
      expect(cell.className).toContain('col-start-1');
      expect(cell.className).toContain('row-start-1');
    }
    expect(host.querySelector('[data-slot="save-state"]')?.className).toContain(
      'inline-grid',
    );
  });
});

describe('SaveState · held states', () => {
  it('mounts only Saved and Saving… while nothing is held', () => {
    const host = mount(<SaveState state="saved" />);

    expect(cells(host)).toHaveLength(2);
  });

  it.each<[SaveStateKind, string]>([
    ['error', 'Not saved'],
    ['changed-elsewhere', 'Changed elsewhere'],
    ['chat-working', 'A chat is changing this'],
  ])('mounts the %s cell only while it is the state', (state, words) => {
    const host = mount(
      <SaveState state={state} onRetry={() => {}} onReload={() => {}} />,
    );

    expect(cells(host)).toHaveLength(3);
    expect(host.textContent).toContain(words);
    expect(activeCell(host).textContent).toContain(words);
  });

  it.each<SaveStateKind>(['error', 'changed-elsewhere', 'chat-working'])(
    'lets the %s words give way in a tight row while its button keeps its width',
    (state) => {
      const host = mount(
        <SaveState
          state={state}
          onRetry={() => {}}
          onReload={() => {}}
          onOpenChat={() => {}}
        />,
      );

      expect(
        host.querySelector('[data-slot="save-state"]')?.className,
      ).toContain('grid-cols-[minmax(0,auto)]');
      const cell = activeCell(host);
      expect(cell.className).toContain('min-w-0');
      expect(cell.querySelector('span.truncate')).not.toBeNull();
      expect(cell.querySelector('button')?.className).toContain('shrink-0');
    },
  );
});
