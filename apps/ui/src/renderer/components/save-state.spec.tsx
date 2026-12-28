// @vitest-environment jsdom
import { act, type ReactElement } from 'react';
import type { Root } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';

import { mountRoots } from '../__tests__/mount-into-document';
import { SAVED_SHOWN_MS, SaveState, type SaveStateKind } from './save-state';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

const openRoot = mountRoots();

function mount(element: ReactElement): HTMLDivElement {
  ({ root, container } = openRoot());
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

  it('draws no Retry when the page has nothing to send again', () => {
    const host = mount(<SaveState state="error" />);
    const active = activeCell(host);
    expect(active.textContent).toBe('Not saved');
    expect(active.querySelector('button')).toBeNull();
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
});

describe('SaveState · held states', () => {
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
});

describe('SaveState · fades', () => {
  const inSight = (): string[] =>
    cells(container!)
      .filter((cell) => !cell.hasAttribute('inert'))
      .map((cell) => cell.textContent);
  const show = (state: SaveStateKind): void =>
    act(() =>
      root!.render(<SaveState state={state} fades onRetry={() => {}} />),
    );

  it('says Saved for two seconds after a save and never before one', () => {
    vi.useFakeTimers();
    try {
      mount(<SaveState state="saved" fades />);
      expect(inSight()).toEqual([]);

      show('saving');
      expect(inSight()).toEqual(['Saving…']);
      show('saved');
      expect(inSight()).toEqual(['Saved']);

      act(() => {
        vi.advanceTimersByTime(SAVED_SHOWN_MS);
      });
      expect(inSight()).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps a refusal in sight for as long as it stands', () => {
    vi.useFakeTimers();
    try {
      mount(<SaveState state="saving" fades />);
      show('error');
      act(() => {
        vi.advanceTimersByTime(SAVED_SHOWN_MS * 10);
      });

      expect(inSight()).toEqual(['Not savedRetry']);
    } finally {
      vi.useRealTimers();
    }
  });
});
