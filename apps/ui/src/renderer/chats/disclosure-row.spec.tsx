// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { PHONE_TOUCH_REACH_TALL_CLASS } from '../components/ui/touch-reach';
import { DisclosureRow } from './disclosure-row';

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

const MESSAGE = 'spawn cursor-agent ENOENT\nfull stderr line 2\nline 3';

describe('DisclosureRow', () => {
  it('a click expands the FULL message; a second click collapses it again', () => {
    act(() =>
      root.render(<DisclosureRow caption="flaky · error" message={MESSAGE} />),
    );
    const toggle = container.querySelector('button[aria-expanded]')!;

    act(() => {
      toggle.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(container.textContent).toContain('full stderr line 2');
    expect(container.textContent).toContain('line 3');
    expect(toggle.getAttribute('aria-expanded')).toBe('true');

    act(() => {
      toggle.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(container.textContent).not.toContain('full stderr line 2');
  });

  describe('a failure and a sign-in problem', () => {
    it('draws a command named in the headline as code, keeping the details verbatim', () => {
      const message =
        'Switch back with `cursor-agent update --channel cursor`.';
      act(() =>
        root.render(<DisclosureRow caption="error" message={message} />),
      );

      const row = container.querySelector('[data-role="error"]')!;
      expect(row.querySelector('code')?.textContent).toBe(
        'cursor-agent update --channel cursor',
      );
      expect(row.textContent).not.toContain('`');

      act(() => {
        container
          .querySelector<HTMLButtonElement>('button[aria-expanded]')!
          .click();
      });
      expect(container.querySelector('pre')?.textContent).toContain(message);
    });

    it('wears the attention tint and offers Sign in when the CLI is signed out', () => {
      act(() =>
        root.render(
          <DisclosureRow
            caption="cursor"
            message="cursor is signed out — sign in to carry on with this chat."
            recovery={{
              label: 'Sign in',
              icon: null,
              title: 'Sign in',
              onClick: () => undefined,
            }}
          />,
        ),
      );

      const row = container.querySelector('[data-role="error"]');
      expect(row?.className).toContain('bg-attention-soft');
      expect(row?.className).not.toContain('destructive-soft');
      expect(container.querySelector('button')?.textContent).toContain(
        'Sign in',
      );
    });
  });

  describe('the muted tone', () => {
    it('keeps the figure whole on one line, lets the caption give way, and reaches 40px on a phone', () => {
      act(() =>
        root.render(
          <DisclosureRow
            tone="muted"
            caption="conversation compacted automatically"
            detail="29.4k tokens summarised"
            message={MESSAGE}
          />,
        ),
      );
      const toggle = container.querySelector('button[aria-expanded]')!;
      const [caption, figure] = [...toggle.querySelectorAll(':scope > span')];

      expect(caption!.className.split(' ')).toEqual(
        expect.arrayContaining(['min-w-0', 'truncate']),
      );
      expect(caption!.className.split(' ')).not.toContain('shrink-0');
      expect(figure!.className.split(' ')).toEqual(
        expect.arrayContaining(['shrink-0', 'whitespace-nowrap']),
      );
      expect(toggle.className).toContain(PHONE_TOUCH_REACH_TALL_CLASS);
    });
  });

  describe('the recovery action', () => {
    // The row no longer knows WHICH recovery this is — the caller owns the
    // wording, the glyph and the action — so these specs pin the seam with a
    // stand-in. Which recovery is offered for which failure is
    // `transcript-item`'s decision and is pinned there.
    const TITLE = 'Do the thing that fixes this';
    const recovery = (
      onClick: () => void,
    ): {
      label: string;
      icon: React.ReactNode;
      title: string;
      onClick: () => void;
    } => ({ label: 'Fix it', icon: null, title: TITLE, onClick });
    const recoveryButton = (): HTMLButtonElement =>
      container.querySelector<HTMLButtonElement>(`button[title="${TITLE}"]`)!;
    const expanded = (): string | null =>
      container
        .querySelector('button[aria-expanded]')!
        .getAttribute('aria-expanded');

    it('is absent unless the failure has a known cure', () => {
      act(() =>
        root.render(<DisclosureRow caption="error" message={MESSAGE} />),
      );

      expect(container.querySelector(`button[title="${TITLE}"]`)).toBeNull();
    });

    it('is offered COLLAPSED, not hidden behind the disclosure', () => {
      // The cure is the point of the row. Behind a disclosure it sits roughly
      // where it already was — invisible to a user who does not know it exists.
      act(() =>
        root.render(
          <DisclosureRow
            caption="error"
            message={MESSAGE}
            recovery={recovery(() => {})}
          />,
        ),
      );

      expect(expanded()).toBe('false');
      expect(recoveryButton().textContent).toContain('Fix it');
    });

    it('fires its own handler without also toggling the row', () => {
      // A button nested INSIDE the expand button would do both — and is invalid
      // DOM besides. This is what pins it as a sibling.
      let fired = 0;
      act(() =>
        root.render(
          <DisclosureRow
            caption="error"
            message={MESSAGE}
            recovery={recovery(() => void (fired += 1))}
          />,
        ),
      );

      act(() => {
        recoveryButton().dispatchEvent(
          new MouseEvent('click', { bubbles: true }),
        );
      });

      expect(fired).toBe(1);
      expect(expanded()).toBe('false');
    });
  });
});

describe('the facts under a failure', () => {
  const FACTS = [
    { label: 'code', value: 'api_error' },
    { label: 'http status', value: '404' },
    { label: 'request id', value: 'req_011CeAL4KP2RkG9YEPGrdi2n' },
  ];

  it('keeps them behind the disclosure, with the sentence on the collapsed line', () => {
    // The sentence is what a reader recognises the failure by, and a row that
    // led with `404 · req_011Ce…` would push it out of a 260px-narrower
    // transcript. The detail is for the moment someone opens the row to report
    // it.
    act(() =>
      root.render(
        <DisclosureRow
          caption="error"
          message="API Error: Connection lost mid-response."
          facts={FACTS}
          copyText="the whole report"
        />,
      ),
    );

    expect(container.textContent).toContain('Connection lost mid-response');
    expect(container.textContent).not.toContain('req_011CeAL4KP2RkG9YEPGrdi2n');
    expect(
      container.querySelector('button[aria-label="Copy the error report"]'),
    ).toBeNull();

    act(() => {
      container.querySelector('button')?.click();
    });

    expect(container.textContent).toContain('http status');
    expect(container.textContent).toContain('req_011CeAL4KP2RkG9YEPGrdi2n');
    // …and the whole thing is copyable, which is what a failure is FOR: it
    // gets handed to somebody.
    expect(
      container.querySelector('button[aria-label="Copy the error report"]'),
    ).not.toBeNull();
  });

  it('puts the copy control BESIDE the message, never in a band of its own', () => {
    // The reported "strange padding": given its own row the icon reserved a
    // full band of empty panel under the last line, so a short failure's card
    // ended in a third of blank fill with one small glyph floating in it.
    act(() =>
      root.render(
        <DisclosureRow
          caption="error"
          message="claude run failed (aborted_streaming)"
          facts={FACTS}
          copyText="the whole report"
        />,
      ),
    );
    act(() => {
      container.querySelector('button')?.click();
    });

    const body = container.querySelector('pre')!;
    const copy = container.querySelector(
      'button[aria-label="Copy the error report"]',
    )!;
    expect(copy.parentElement).toBe(body.parentElement);
    // And nothing is left standing between the message and the card's edge.
    expect(body.parentElement?.nextElementSibling).toBeNull();
  });

  it('renders exactly as before for a failure that reported none', () => {
    act(() =>
      root.render(<DisclosureRow caption="error" message="it broke" />),
    );
    act(() => {
      container.querySelector('button')?.click();
    });

    expect(container.querySelector('dl')).toBeNull();
    expect(
      container.querySelector('button[aria-label="Copy the error report"]'),
    ).toBeNull();
  });
});
