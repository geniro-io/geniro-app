// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { writeClipboardMock } = vi.hoisted(() => ({
  writeClipboardMock: vi.fn(() => Promise.resolve()),
}));
vi.mock('../clipboard', () => ({ writeClipboard: writeClipboardMock }));

import { ErrorBanner } from './error-banner';
import { PHONE_TOUCH_REACH_TALL_CLASS } from './ui/touch-reach';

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

function strip(): HTMLElement {
  const el = container.querySelector<HTMLElement>('[data-tone]');
  if (!el) {
    throw new Error('no banner rendered');
  }
  return el;
}

function message(): HTMLElement {
  const el = container.querySelector<HTMLElement>('[role="alert"]');
  if (!el) {
    throw new Error('no message rendered');
  }
  return el;
}

function glyphSlot(): HTMLElement {
  const el = strip().querySelector<HTMLElement>(':scope > [aria-hidden]');
  if (!el) {
    throw new Error('no glyph slot rendered');
  }
  return el;
}

describe('ErrorBanner', () => {
  it('stretches its dismiss cross to a 40px phone press box without growing it', () => {
    render();

    const names = container
      .querySelector('button[aria-label="Dismiss error"]')!
      .className.split(/\s+/);
    expect(names).toEqual(
      expect.arrayContaining(PHONE_TOUCH_REACH_TALL_CLASS.split(' ')),
    );
  });

  it('announces the failure to assistive tech', () => {
    // The strip appears without any focus change, so the alert role is the
    // only thing that reports it to a screen reader at all.
    render();

    expect(message().textContent).toBe('daemon down');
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

  it('is a crimson error by default, with a crimson glyph', () => {
    render();

    expect(strip().className).toContain('bg-destructive-soft');
    expect(strip().className).not.toContain('bg-attention-soft');
    expect(glyphSlot().className).toContain('text-destructive');
  });

  it('uses the attention tone for a warning, never the error tone', () => {
    // A guard that refused to switch branch over uncommitted work is the app
    // doing its job, so the strip is caramel rather than red. The dismiss
    // control follows the tone: "Dismiss error" on a warning is a false name.
    render({ tone: 'warning', message: 'Uncommitted changes in this folder' });

    expect(strip().className).toContain('bg-attention-soft');
    expect(strip().className).not.toContain('bg-destructive-soft');
    expect(glyphSlot().className).toContain('text-attention');
    expect(glyphSlot().className).not.toContain('text-destructive');
    expect(
      container.querySelector('button[aria-label="Dismiss warning"]'),
    ).not.toBeNull();
    expect(
      container.querySelector('button[aria-label="Dismiss error"]'),
    ).toBeNull();
  });

  it.each(['error', 'warning'] as const)(
    'writes the message in ink in the %s tone',
    (tone) => {
      render({ tone });

      expect(message().className).toContain('text-foreground');
      expect(message().className).not.toContain('text-destructive');
      expect(message().className).not.toContain('text-attention');
      expect(message().className).not.toContain('text-warning');
    },
  );

  it('draws the glyph of its tone when the caller passes none', () => {
    render({ tone: 'error' });
    expect(glyphSlot().querySelector('svg')?.getAttribute('class')).toContain(
      'lucide-circle-alert',
    );

    render({ tone: 'warning' });
    expect(glyphSlot().querySelector('svg')?.getAttribute('class')).toContain(
      'lucide-triangle-alert',
    );
  });

  it("puts a caller's own icon in the glyph's place", () => {
    render({ icon: <i data-testid="own-glyph" /> });

    expect(glyphSlot().querySelector('svg')).toBeNull();
    expect(
      glyphSlot().querySelector('[data-testid="own-glyph"]'),
    ).not.toBeNull();
  });

  it.each(['error', 'warning'] as const)(
    'dismisses with a neutral close control in the %s tone',
    (tone) => {
      render({ tone });

      const close = container.querySelector<HTMLButtonElement>(
        'button[aria-label^="Dismiss "]',
      );
      expect(close?.className).toContain('text-muted-foreground');
      expect(close?.className).not.toContain('text-destructive');
      expect(close?.className).not.toContain('text-attention');
      expect(close?.className).not.toContain('text-warning');
    },
  );

  it('renders a recovery action before the dismiss control', () => {
    // Order is the point: the way out reads first, the close last.
    render({ action: <button type="button">Delete this run</button> });

    const labels = [...container.querySelectorAll('button')].map(
      (button) => button.textContent || button.getAttribute('aria-label'),
    );
    expect(labels).toEqual(['Delete this run', 'Dismiss error']);
  });

  it('owns its radius and padding, and carries its tone as the fill', () => {
    render();

    expect(strip().className).toContain('rounded-lg');
    expect(strip().className).toContain('py-2.5');
    expect(strip().className).toContain('pl-3.5');
    expect(strip().className).toContain('pr-2.5');
    expect(strip().className).not.toContain('bg-destructive/10');
  });

  it('lets a caller inset it without eating the padding it owns', () => {
    // The padding is the component's, so a caller positions with MARGIN. This
    // pins the merge order rather than the callers: a `className` arriving
    // last must not be able to strip the strip's own inset.
    render({ className: 'mx-3 mb-1' });

    expect(strip().className).toContain('py-2.5');
    expect(strip().className).toContain('pl-3.5');
    expect(strip().className).toContain('mx-3');
  });

  it('keeps the icon, the action and the close control on the first line', () => {
    // A wrapped message must not drag the glyph or the buttons to its middle:
    // the row aligns its pieces at the top, and each piece is one line tall
    // and centres its own content on that line.
    render({ action: <button type="button">Retry</button> });

    expect(strip().className).toContain('items-start');
    expect(glyphSlot().className).toContain('h-5');
    expect(glyphSlot().className).toContain('items-center');
    for (const button of container.querySelectorAll('button')) {
      expect(button.parentElement?.className).toContain('h-5');
      expect(button.parentElement?.className).toContain('items-center');
    }
  });

  it('wraps the whole message instead of cutting it short', () => {
    render({
      message:
        'daemon POST /v1/chats/run-42/messages failed (409): RUN_ARCHIVED — this chat has been archived and no longer accepts new messages',
    });

    expect(message().className).toContain('break-words');
    expect(message().className).not.toContain('truncate');
    expect(message().className).not.toContain('line-clamp');
    expect(message().className).not.toContain('whitespace-nowrap');
  });

  it('has a compact size for a strip inside another control', () => {
    render({ size: 'sm' });

    expect(strip().className).toContain('py-1.5');
    expect(strip().className).toContain('pl-2.5');
    expect(message().className).toContain('text-xs');
  });

  it.each([
    ['error', 'bg-destructive-soft', 'text-destructive'],
    ['warning', 'bg-attention-soft', 'text-attention'],
  ] as const)(
    'keeps the %s tone colours in the compact size',
    (tone, fill, glyph) => {
      render({ size: 'sm', tone });

      expect(strip().className).toContain(fill);
      expect(glyphSlot().className).toContain(glyph);
    },
  );

  it('omits the action slot entirely when there is no way out to offer', () => {
    render();

    expect(container.querySelectorAll('button')).toHaveLength(1);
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

  it('sets Details in the sentence’s own type, so the line keeps its height', () => {
    render({ size: 'sm', message: 'Could not send.', detail: 'boom' });

    expect(
      container.querySelector('[data-slot="error-banner-details"]')?.className,
    ).toContain('[font:inherit]');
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

    it('leaves a path under the home folder as ordinary text', () => {
      const text =
        'Could not read ~/my-config.json, then cd ~/work-tree and open ~/Library/x-y/z';
      render({ message: text });

      expect(commands()).toEqual([]);
      expect(message().textContent).toBe(text);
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
