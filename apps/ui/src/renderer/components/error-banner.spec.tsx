// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { writeClipboardMock } = vi.hoisted(() => ({
  writeClipboardMock: vi.fn(() => Promise.resolve()),
}));
vi.mock('../clipboard', () => ({ writeClipboard: writeClipboardMock }));

import { ErrorBanner } from './error-banner';
import {
  PHONE_TOUCH_REACH_CLASS,
  PHONE_TOUCH_REACH_TALL_CLASS,
} from './ui/touch-reach';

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

type Props = React.ComponentProps<typeof ErrorBanner>;

function render(props: Partial<Props> = {}): void {
  act(() => {
    root.render(
      <ErrorBanner message="daemon down" onDismiss={vi.fn()} {...props} />,
    );
  });
}

function message(): HTMLElement {
  const el = container.querySelector<HTMLElement>('[role="alert"]');
  if (!el) {
    throw new Error('no message rendered');
  }
  return el;
}

describe('ErrorBanner', () => {
  const dismissNames = (): string[] =>
    container
      .querySelector('button[aria-label="Dismiss error"]')!
      .className.split(/\s+/);

  it('stretches its dismiss cross to a 40px phone press box without growing it', () => {
    render();

    expect(dismissNames()).toEqual(
      expect.arrayContaining(PHONE_TOUCH_REACH_CLASS.split(' ')),
    );
    expect(dismissNames()).toContain('size-6');
  });

  it('keeps the compact strip’s press box as narrow as its cross, clear of the action beside it', () => {
    render({ size: 'sm' });

    expect(dismissNames()).toEqual(
      expect.arrayContaining(PHONE_TOUCH_REACH_TALL_CLASS.split(' ')),
    );
    expect(dismissNames()).not.toContain('max-sm:after:min-w-touch');
  });

  it('closes on the dismiss control', () => {
    const onDismiss = vi.fn();
    render({ onDismiss });

    act(() => {
      container
        .querySelector<HTMLButtonElement>('button[aria-label="Dismiss error"]')
        ?.click();
    });

    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('renders a recovery action before the dismiss control', () => {
    // Order is the point: the way out reads first, the close last.
    render({ action: <button type="button">Delete this run</button> });

    const labels = [...container.querySelectorAll('button')].map(
      (button) => button.textContent || button.getAttribute('aria-label'),
    );
    expect(labels).toEqual(['Delete this run', 'Dismiss error']);
  });
});

describe('ErrorBanner detail', () => {
  it('keeps the technical text behind a Details press', () => {
    render({ message: 'Could not send.', detail: 'FetchError: boom' });

    const toggle = container.querySelector<HTMLButtonElement>(
      '[data-slot="error-banner-details"]',
    )!;
    expect(container.textContent).not.toContain('FetchError: boom');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');

    act(() => toggle.click());

    expect(
      container.querySelector('[data-slot="error-banner-detail"]')?.textContent,
    ).toBe('FetchError: boom');
    expect(toggle.textContent).toBe('Hide details');
  });

  it('copies the technical text whole from beside it', async () => {
    render({
      message: 'Couldn’t load your chats.',
      detail: 'daemon GET /v1/chats failed (no answer): Failed to fetch',
    });
    act(() =>
      container
        .querySelector<HTMLButtonElement>('[data-slot="error-banner-details"]')!
        .click(),
    );

    await act(async () => {
      container
        .querySelector<HTMLButtonElement>('button[aria-label="Copy details"]')!
        .click();
    });

    expect(writeClipboardMock).toHaveBeenCalledWith(
      'daemon GET /v1/chats failed (no answer): Failed to fetch',
    );
  });

  it('offers no Details without a detail', () => {
    render();

    expect(
      container.querySelector('[data-slot="error-banner-details"]'),
    ).toBeNull();
  });

  describe('a slash command in the message', () => {
    function commands(): string[] {
      return [
        ...container.querySelectorAll('[data-slot="banner-command"]'),
      ].map((el) => el.textContent ?? '');
    }

    it('is one unit that never splits at its hyphen, and the sentence reads as written', () => {
      const text =
        'Geniro sets Grok’s approval mode, so /always-approve is not passed to Grok.';
      render({ message: text });

      expect(commands()).toEqual(['/always-approve']);
      expect(message().textContent).toBe(text);
      const unit = container.querySelector<HTMLElement>(
        '[data-slot="banner-command"]',
      )!;
      expect(unit.className).toContain('inline-block');
      expect(unit.className).toContain('max-w-full');
      expect(unit.className).toContain('[overflow-wrap:anywhere]');
    });

    it('is found at the start, before a full stop, in brackets and with a colon form', () => {
      render({
        message:
          '/compact is busy, try (/geniro:review) or /clear. Then /a-b: again',
      });

      expect(commands()).toEqual([
        '/compact',
        '/geniro:review',
        '/clear',
        '/a-b',
      ]);
      expect(message().textContent).toBe(
        '/compact is busy, try (/geniro:review) or /clear. Then /a-b: again',
      );
    });

    it('leaves a path, an address, a fraction and a lone slash as ordinary text', () => {
      const text =
        'daemon GET /v1/chats failed at /Users/me/work-tree, see https://example.com/a-b, 3/4 and/or press / to see';
      render({ message: text });

      expect(commands()).toEqual([]);
      expect(message().textContent).toBe(text);
      expect(container.querySelector('[role="alert"]')?.children.length).toBe(
        0,
      );
    });

    it('leaves a command too long for a phone line as ordinary text, and keeps the longest one that fits', () => {
      const fits = '/' + 'a'.repeat(31);
      const tooLong = '/' + 'a'.repeat(32);
      render({ message: `No ${fits} here, nor ${tooLong} there` });

      expect(commands()).toEqual([fits]);
      expect(message().textContent).toBe(
        `No ${fits} here, nor ${tooLong} there`,
      );
    });
  });
});
