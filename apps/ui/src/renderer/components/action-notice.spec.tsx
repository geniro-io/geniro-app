// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { stubPhoneViewport } from '../__tests__/phone-viewport';
import {
  ActionNotice,
  CoveringNoticeHost,
  DEFAULT_ACTION_NOTICE_MS,
  type NoticeApi,
  NoticeHost,
  NoticeHostProvider,
  type NoticeInput,
  useNotice,
} from './action-notice';
import { CreatePill } from './create-pill';
import { PHONE_TOUCH_REACH_CLASS } from './ui/touch-reach';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

function renderNotice(
  props: Partial<React.ComponentProps<typeof ActionNotice>>,
): void {
  act(() => {
    root.render(
      <ActionNotice
        icon="💡"
        title="Learning from “Refactor the parser”"
        onDismiss={vi.fn()}
        {...props}
      />,
    );
  });
}

function noticeOf(): HTMLElement {
  return container.querySelector<HTMLElement>('[data-slot="action-notice"]')!;
}

function advance(ms: number): void {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
});

describe('a phone page’s create button', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('never raises the notice over itself, which then stands at the bottom', () => {
    stubPhoneViewport();

    act(() => root.render(<CreatePill label="New task" onPress={vi.fn()} />));

    expect(container.querySelector('[data-slot="create-pill"]')).not.toBeNull();
    expect(container.querySelector('[data-notice-above]')).toBeNull();
  });
});

describe('ActionNotice', () => {
  it('stretches its dismiss cross to a 44px phone press box', () => {
    renderNotice({});

    const names = container
      .querySelector('button[aria-label="Hide"]')!
      .className.split(/\s+/);
    expect(names).toEqual(
      expect.arrayContaining(PHONE_TOUCH_REACH_CLASS.split(' ')),
    );
  });

  it('withdraws itself after eight seconds by default', () => {
    const onDismiss = vi.fn();
    renderNotice({ onDismiss });

    advance(DEFAULT_ACTION_NOTICE_MS - 1);
    expect(onDismiss).not.toHaveBeenCalled();

    advance(1);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('the close control dismisses it at once', () => {
    const onDismiss = vi.fn();
    renderNotice({ onDismiss });

    act(() => {
      container
        .querySelector<HTMLButtonElement>('button[aria-label="Hide"]')!
        .click();
    });

    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('draws one quiet action that runs its own handler', () => {
    const skip = vi.fn();
    renderNotice({ action: { label: 'Skip', onAction: skip } });

    const buttons = [
      ...noticeOf().querySelectorAll<HTMLButtonElement>('button'),
    ];
    const action = buttons.find((button) => button.textContent === 'Skip')!;
    expect(action.className).toContain('shrink-0');
    expect(
      buttons.filter((button) => button.textContent === 'Skip'),
    ).toHaveLength(1);

    act(() => action.click());
    expect(skip).toHaveBeenCalledTimes(1);
  });
});

const LEFT_THE_PAGE_MS = 200;
let notices: NoticeApi;

function CaptureNotices(): null {
  notices = useNotice();
  return null;
}

function renderHosted(): void {
  act(() => {
    root.render(
      <NoticeHostProvider>
        <CaptureNotices />
        <NoticeHost />
      </NoticeHostProvider>,
    );
  });
}

function show(overrides: Partial<NoticeInput>): void {
  act(() => {
    notices.show({
      icon: '💡',
      title: 'Learning from “Refactor the parser”',
      ...overrides,
    });
  });
}

function hostOf(): HTMLElement {
  return container.querySelector<HTMLElement>('[data-slot="notice-host"]')!;
}

function noticeCount(): number {
  return container.querySelectorAll('[data-slot="action-notice"]').length;
}

describe('CoveringNoticeHost', () => {
  function renderCovered(covers: readonly string[]): void {
    act(() => {
      root.render(
        <NoticeHostProvider>
          <CaptureNotices />
          <NoticeHost />
          {covers.map((name) => (
            <div key={name} data-cover={name} tabIndex={-1}>
              <CoveringNoticeHost />
            </div>
          ))}
        </NoticeHostProvider>,
      );
    });
  }
  const holder = (): string | null | undefined =>
    noticeOf().closest('[data-cover]')?.getAttribute('data-cover');

  it('draws the notice once, in the surface opened last, and hands it down as each closes', () => {
    renderCovered([]);
    show({ id: 'a' });
    renderCovered(['window']);
    expect(holder()).toBe('window');

    renderCovered(['window', 'inbox']);
    expect(noticeCount()).toBe(1);
    expect(holder()).toBe('inbox');

    renderCovered(['window']);
    expect(noticeCount()).toBe(1);
    expect(holder()).toBe('window');

    renderCovered([]);
    expect(noticeCount()).toBe(1);
    expect(holder()).toBeUndefined();
  });

  it('gives focus its action held to the surface it floated over', async () => {
    renderCovered(['inbox']);
    show({ action: { label: 'Undo', onAction: vi.fn() } });
    const undo = [...noticeOf().querySelectorAll('button')].find(
      (button) => button.textContent === 'Undo',
    )!;
    act(() => {
      undo.focus();
      undo.click();
    });
    advance(LEFT_THE_PAGE_MS);
    await act(async () => {
      await Promise.resolve();
    });

    expect(noticeCount()).toBe(0);
    expect(document.activeElement).toBe(
      container.querySelector('[data-cover="inbox"]'),
    );
  });
});

describe('NoticeHost', () => {
  it('a notice with the id of the one on screen takes its new content, and its countdown starts over', () => {
    renderHosted();
    show({ id: 'archived:run-1', title: 'Archived one' });
    const hostBefore = hostOf();
    advance(DEFAULT_ACTION_NOTICE_MS - 2_000);
    const before = noticeOf();

    show({ id: 'archived:run-1', title: 'Undo failed', detail: 'offline' });

    expect(hostOf()).toBe(hostBefore);
    expect(noticeOf()).not.toBe(before);
    expect(container.textContent).toContain('Undo failed');
    expect(container.textContent).not.toContain('Archived one');

    advance(DEFAULT_ACTION_NOTICE_MS - 2_000);
    expect(noticeCount()).toBe(1);
    expect(container.textContent).toContain('Undo failed');

    advance(3_000);
    advance(LEFT_THE_PAGE_MS);
    expect(noticeCount()).toBe(0);
  });

  it('withdraws after eight seconds, fading out, then calls onClose', () => {
    const onClose = vi.fn();
    renderHosted();
    show({ onClose });

    advance(DEFAULT_ACTION_NOTICE_MS - 1);
    expect(onClose).not.toHaveBeenCalled();

    advance(1);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(hostOf().querySelector('.animate-fade-out')).not.toBeNull();

    advance(LEFT_THE_PAGE_MS);
    expect(noticeCount()).toBe(0);
  });

  it('its action runs its handler, then withdraws it and calls onClose', () => {
    const onAction = vi.fn();
    const onClose = vi.fn();
    renderHosted();
    show({ action: { label: 'Undo', onAction }, onClose });

    act(() => {
      [...container.querySelectorAll<HTMLButtonElement>('button')]
        .find((button) => button.textContent === 'Undo')!
        .click();
    });
    expect(onAction).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);

    advance(LEFT_THE_PAGE_MS);
    expect(noticeCount()).toBe(0);
  });

  it('dismiss(id) withdraws that notice without calling onClose, and another id leaves it', () => {
    const onClose = vi.fn();
    renderHosted();
    show({ id: 'a', onClose });

    act(() => {
      notices.dismiss('b');
    });
    expect(noticeCount()).toBe(1);

    act(() => {
      notices.dismiss('a');
    });
    expect(onClose).not.toHaveBeenCalled();

    advance(LEFT_THE_PAGE_MS);
    expect(noticeCount()).toBe(0);
  });

  it('a notice with another id replaces the one on screen, and calls the replaced one’s onClose once', () => {
    const onClose = vi.fn();
    renderHosted();
    show({ id: 'a', title: 'First notice', onClose });
    show({ id: 'b', title: 'Second notice' });

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain('Second notice');
    expect(container.textContent).not.toContain('First notice');

    advance(DEFAULT_ACTION_NOTICE_MS + LEFT_THE_PAGE_MS);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('a notice replaced after its close control was pressed does not call onClose again', () => {
    const onClose = vi.fn();
    renderHosted();
    show({ id: 'a', title: 'First notice', onClose });
    act(() => {
      container
        .querySelector<HTMLButtonElement>('button[aria-label="Hide"]')!
        .click();
    });
    expect(onClose).toHaveBeenCalledTimes(1);

    show({ title: 'Second notice' });

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('a notice dismissed by id and then replaced by another does not call onClose', () => {
    const onClose = vi.fn();
    renderHosted();
    show({ id: 'a', title: 'First notice', onClose });
    act(() => {
      notices.dismiss('a');
    });

    show({ id: 'b', title: 'Second notice' });

    expect(onClose).not.toHaveBeenCalled();
  });

  it('keeps a notice with a long line within the screen, so its cross stays on it', () => {
    renderHosted();
    show({ detail: 'read the knowledge document '.repeat(8) });

    const holder = noticeOf().parentElement!;
    expect(holder.className.split(/\s+/)).toEqual(
      expect.arrayContaining(['min-w-0', 'max-w-[calc(100%-16px)]']),
    );
  });
});
