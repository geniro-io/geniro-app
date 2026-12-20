// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  ActionNotice,
  DEFAULT_ACTION_NOTICE_MS,
  type NoticeApi,
  NoticeHost,
  NoticeHostProvider,
  type NoticeInput,
  useNotice,
} from './action-notice';
import { PHONE_TOUCH_REACH_TALL_CLASS } from './ui/touch-reach';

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

function hover(target: HTMLElement, entering: boolean): void {
  act(() => {
    target.dispatchEvent(
      new MouseEvent(entering ? 'mouseover' : 'mouseout', {
        bubbles: true,
      }),
    );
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

describe('ActionNotice', () => {
  it('stretches its dismiss cross to a 40px phone press box', () => {
    renderNotice({});

    const names = container
      .querySelector('button[aria-label="Dismiss"]')!
      .className.split(/\s+/);
    expect(names).toEqual(
      expect.arrayContaining(PHONE_TOUCH_REACH_TALL_CLASS.split(' ')),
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

  it('withdraws after the duration it is given', () => {
    const onDismiss = vi.fn();
    renderNotice({ onDismiss, durationMs: 2_000 });

    advance(1_999);
    expect(onDismiss).not.toHaveBeenCalled();

    advance(1);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('a pointer over it pauses the countdown, and leaving resumes it with the time left', () => {
    const onDismiss = vi.fn();
    renderNotice({ onDismiss, durationMs: 10_000 });

    advance(4_000);
    hover(noticeOf(), true);
    advance(60_000);
    expect(onDismiss).not.toHaveBeenCalled();

    hover(noticeOf(), false);
    advance(5_999);
    expect(onDismiss).not.toHaveBeenCalled();

    advance(1);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('the close control dismisses it at once', () => {
    const onDismiss = vi.fn();
    renderNotice({ onDismiss });

    act(() => {
      container
        .querySelector<HTMLButtonElement>('button[aria-label="Dismiss"]')!
        .click();
    });

    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('draws its title and detail each on one line, the detail muted', () => {
    renderNotice({
      title: 'Learning from “A very long thread title”',
      detail: 'claude-haiku-5-5 · ≈$0.02 · $0.12 today',
    });

    const title = noticeOf().querySelector<HTMLElement>(
      '[data-slot="action-notice-title"]',
    )!;
    const detail = noticeOf().querySelector<HTMLElement>(
      '[data-slot="action-notice-detail"]',
    )!;
    expect(title.textContent).toBe('Learning from “A very long thread title”');
    expect(title.className).toContain('truncate');
    expect(detail.textContent).toBe('claude-haiku-5-5 · ≈$0.02 · $0.12 today');
    expect(detail.className).toContain('text-muted-foreground');
  });

  it('draws the icon in its own cell, beside the text', () => {
    renderNotice({ icon: '💡' });

    expect(
      noticeOf().querySelector('[data-slot="action-notice-icon"]')?.textContent,
    ).toBe('💡');
  });

  it('draws no detail line when it has none', () => {
    renderNotice({});

    expect(
      noticeOf().querySelector('[data-slot="action-notice-detail"]'),
    ).toBeNull();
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

  it('draws its action at the notice’s own 26px, not the 28px control height', () => {
    renderNotice({ action: { label: 'Skip', onAction: () => undefined } });

    const action = [
      ...noticeOf().querySelectorAll<HTMLButtonElement>('button'),
    ].find((button) => button.textContent === 'Skip')!;
    expect(action.classList.contains('h-[26px]')).toBe(true);
    expect(action.classList.contains('h-control')).toBe(false);
  });

  it('draws no action when it has none', () => {
    renderNotice({});

    expect(noticeOf().textContent).not.toContain('Skip');
  });

  it('announces itself politely, as a status', () => {
    renderNotice({});

    expect(noticeOf().getAttribute('role')).toBe('status');
    expect(noticeOf().textContent).toContain('Learning from');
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

describe('NoticeHost', () => {
  it('draws the current notice centred at the bottom of the page, out of the flow', () => {
    renderHosted();
    show({});

    expect(hostOf().className).toContain('absolute');
    expect(hostOf().className).toContain('bottom-4');
    expect(hostOf().className).toContain('pointer-events-none');
    expect(hostOf().contains(noticeOf())).toBe(true);
    expect(noticeOf().closest('.pointer-events-auto')).not.toBeNull();
  });

  it('a new notice replaces the one on screen', () => {
    renderHosted();
    show({ title: 'First notice' });
    show({ title: 'Second notice' });

    expect(noticeCount()).toBe(1);
    expect(container.textContent).toContain('Second notice');
    expect(container.textContent).not.toContain('First notice');
  });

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

  it('a pointer over it holds the countdown, and leaving resumes it', () => {
    const onClose = vi.fn();
    renderHosted();
    show({ onClose, durationMs: 10_000 });

    advance(4_000);
    hover(noticeOf(), true);
    advance(60_000);
    expect(onClose).not.toHaveBeenCalled();
    expect(noticeCount()).toBe(1);

    hover(noticeOf(), false);
    advance(5_999);
    expect(onClose).not.toHaveBeenCalled();

    advance(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('the close control withdraws it at once and calls onClose', () => {
    const onClose = vi.fn();
    renderHosted();
    show({ onClose });

    act(() => {
      container
        .querySelector<HTMLButtonElement>('button[aria-label="Dismiss"]')!
        .click();
    });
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
        .querySelector<HTMLButtonElement>('button[aria-label="Dismiss"]')!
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

  it('useNotice outside a provider is a no-op that draws nothing', () => {
    act(() => {
      root.render(
        <>
          <CaptureNotices />
          <NoticeHost />
        </>,
      );
    });

    expect(() => show({})).not.toThrow();
    expect(container.querySelector('[data-slot="notice-host"]')).toBeNull();
    expect(container.querySelector('[data-slot="action-notice"]')).toBeNull();
  });
});
