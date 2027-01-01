// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { writeClipboardMock } = vi.hoisted(() => ({
  writeClipboardMock: vi.fn(),
}));

vi.mock('../clipboard', () => ({ writeClipboard: writeClipboardMock }));

import { mountRoots } from '../__tests__/mount-into-document';
import { stubPhoneViewport } from '../__tests__/phone-viewport';
import { pinWholeSecond } from '../__tests__/whole-second';
import { StartupScreen } from './startup-screen';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

beforeEach(pinWholeSecond);

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

const openRoot = mountRoots();

function render(props: React.ComponentProps<typeof StartupScreen>): string {
  ({ root, container } = openRoot());
  act(() => root?.render(<StartupScreen {...props} />));
  return container.textContent ?? '';
}

describe('StartupScreen', () => {
  it('starts a phone that opens a chat on the chat list’s outline, so a swipe back never uncovers the startup screen', () => {
    stubPhoneViewport();
    const starting = (hash: string): string | undefined => {
      window.history.replaceState(null, '', hash);
      render({ since: Date.now() });
      return container!.querySelector<HTMLElement>('[data-slot]')?.dataset.slot;
    };

    expect(starting('#/chats/run-1')).toBe('chat-list-outline');
    expect(starting('#/command-center')).toBe('chat-list-outline');
    expect(starting('#/chats')).toBe('startup-screen');
  });

  it('says the data is being updated, with the step, while the engine migrates', () => {
    const text = render({
      since: Date.now(),
      migrating: { id: '0002-rename', step: 1, of: 2 },
    });

    expect(text).toContain('Updating your data');
    expect(text).toContain('Step 1 of 2');
    expect(text).not.toContain('Opening your chats');
  });

  it('says the chats are safe, keeps the reason behind Details, and copies it with no key in it', async () => {
    const reason =
      'daemon exited during startup (code 1), token=9f8e7d6c5b4a3210';
    const onRetry = vi.fn();
    render({
      since: Date.now(),
      reason,
      onRetry,
    });
    const button = (label: string): HTMLButtonElement =>
      [...container!.querySelectorAll('button')].find(
        (node) => node.textContent === label,
      )!;

    expect(container?.textContent).toContain('Your chats are safe.');
    expect(container?.textContent).not.toContain('daemon exited');
    act(() => button('Details').click());
    const shown = container?.querySelector(
      '[data-slot="error-details"]',
    )?.textContent;
    expect(shown).toContain('daemon exited during startup (code 1)');
    expect(shown).not.toContain('9f8e7d6c5b4a3210');
    await act(async () => button('Copy details').click());
    expect(writeClipboardMock).toHaveBeenCalledWith(shown);
    act(() => button('Retry').click());
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('shows the failure, not the migration, once the start failed', () => {
    const text = render({
      since: Date.now(),
      migrating: { id: '0002-rename', step: 1, of: 1 },
      reason: 'updating your data failed at 0002-rename',
    });

    expect(text).toContain('Geniro couldn’t start');
    expect(text).not.toContain('Updating your data');
  });
});
