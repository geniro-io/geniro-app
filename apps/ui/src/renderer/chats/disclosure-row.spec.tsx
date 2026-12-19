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
  it('wears the destructive tone and collapses to the first line by default', () => {
    act(() =>
      root.render(<DisclosureRow caption="flaky · error" message={MESSAGE} />),
    );

    const row = container.querySelector('[data-role="error"]');
    expect(row).not.toBeNull();
    expect(row?.className).toContain('destructive');
    expect(container.textContent).toContain('spawn cursor-agent ENOENT');
    expect(container.textContent).not.toContain('full stderr line 2');
  });

  it('lets a caption longer than the row give way instead of widening it', () => {
    act(() =>
      root.render(
        <DisclosureRow caption={'x'.repeat(400)} message="m" tone="warning" />,
      ),
    );
    const caption = container.querySelector('button > span')!;

    expect(caption.className.split(' ')).toContain('truncate');
    expect(caption.className.split(' ')).toContain('max-w-[80%]');
  });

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

  it('hangs a list item’s wrapped lines under its text, and leaves other lines flush', () => {
    act(() =>
      root.render(
        <DisclosureRow
          tone="warning"
          caption="commands stopped"
          message={
            'The app was quit, which stopped 2 background commands:\n- pnpm dev --host 127.0.0.1\n- node watch.mjs\nThey were not started again.'
          }
        />,
      ),
    );
    act(() => {
      container
        .querySelector('button[aria-expanded]')!
        .dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    const lines = [...container.querySelectorAll('pre > span')];
    expect(lines.map((line) => line.textContent)).toEqual([
      'The app was quit, which stopped 2 background commands:',
      '- pnpm dev --host 127.0.0.1',
      '- node watch.mjs',
      'They were not started again.',
    ]);
    const items = lines.filter(
      (line) => line.getAttribute('data-slot') === 'list-item',
    );
    expect(items.map((line) => line.textContent)).toEqual([
      '- pnpm dev --host 127.0.0.1',
      '- node watch.mjs',
    ]);
    for (const item of items) {
      expect(item.className).toContain('-indent-[2ch]');
    }
    expect(lines[0]!.className).not.toContain('indent');
  });

  describe('a failure and a sign-in problem', () => {
    it('says the conversation is kept beside a retry', () => {
      act(() =>
        root.render(
          <DisclosureRow
            caption="error"
            message="Run interrupted"
            recovery={{
              label: 'Retry',
              icon: null,
              title: 'Carry on',
              onClick: () => undefined,
            }}
          />,
        ),
      );

      expect(container.textContent).toContain(
        'The conversation is kept. Retry carries on from this point.',
      );
    });

    it('draws the failure headline in the destructive colour, not ink', () => {
      act(() =>
        root.render(
          <DisclosureRow
            caption="error"
            message="Run interrupted — the daemon stopped"
            recovery={{
              label: 'Retry',
              icon: null,
              title: 'Carry on',
              onClick: () => undefined,
            }}
          />,
        ),
      );

      const headline = [...container.querySelectorAll('span')].find(
        (span) => span.textContent === 'Run interrupted — the daemon stopped',
      );
      expect(headline?.className).toContain('text-destructive');
    });

    it('wears the failure tint for a failed turn', () => {
      act(() =>
        root.render(
          <DisclosureRow
            caption="error"
            message="Run interrupted"
            recovery={{
              label: 'Retry',
              icon: null,
              title: 'Carry on',
              onClick: () => undefined,
            }}
          />,
        ),
      );

      const row = container.querySelector('[data-role="error"]');
      expect(row?.className).toContain('bg-destructive-soft');
      expect(row?.className).not.toContain('attention');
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
    // Relayed CLI text is not an advisory: it must not be able to look like one.
    it('drops the failure chrome and the warning glyph, and says it is a system row', () => {
      act(() =>
        root.render(
          <DisclosureRow
            tone="muted"
            caption="conversation compacted"
            message={MESSAGE}
          />,
        ),
      );

      const row = container.querySelector('[data-role="system"]');
      expect(row).not.toBeNull();
      expect(row?.className).not.toContain('destructive');
      expect(container.querySelector('[data-role="error"]')).toBeNull();
      // The glyph is the failure tone's, so the quiet row must not carry it.
      expect(container.querySelector('svg.lucide-triangle-alert')).toBeNull();
      // A SYSTEM line, not a panel: centred, as wide as its own words, and
      // carrying no border or fill of its own. A full-width bordered box reads as
      // something that happened to the user rather than a note about
      // housekeeping — which is what it looked like when this shipped.
      // `classList`, not a substring: `max-w-full` contains "w-full", and the
      // first version of this assertion failed on exactly that.
      expect(row?.classList.contains('self-center')).toBe(true);
      expect(row?.classList.contains('w-full')).toBe(false);
      expect(row?.classList.contains('border')).toBe(false);
      // The `note` variant's own reading, which is the whole ask: same size, same
      // colour, and no italic or fill that would set it apart from "✓ done".
      expect(row?.classList.contains('text-xs')).toBe(true);
      expect(row?.classList.contains('text-muted-foreground')).toBe(true);
      const toggle = container.querySelector('button[aria-expanded]');
      expect(toggle?.className).not.toContain('italic');
      expect(toggle?.className).not.toContain('bg-');
      // The BUTTON must restate the size and weight, because `global.css` gives
      // every `button` the base size and medium weight and an element's own rule
      // beats inheritance — without these the row rendered 15px/500 against the
      // note's 11.25px/400, which is exactly how it shipped and was reported.
      // (jsdom loads no stylesheet, so the class is the only observable here.)
      expect(toggle?.classList.contains('text-xs')).toBe(true);
      expect(toggle?.classList.contains('font-normal')).toBe(true);
      // Opening the row must not MOVE its header. Expanded, the body takes the
      // full column and the container grows with it, so a left-aligned header
      // slid from the middle of the transcript to its left edge — out from under
      // the pointer that had just pressed it. (jsdom does no layout; the centring
      // class is the observable.)
      expect(toggle?.classList.contains('justify-center')).toBe(true);
      expect(
        container
          .querySelector('[data-slot="fold-chevron"]')
          ?.classList.contains('ml-auto'),
      ).toBe(false);
    });

    it('shows `detail` INSTEAD of the message preview while collapsed', () => {
      // The two compete for one line. A row that can state what happened says
      // that, not the first words of text nobody has opened yet.
      act(() =>
        root.render(
          <DisclosureRow
            tone="muted"
            caption="conversation compacted"
            detail="200.2k → 34.1k tokens"
            message={MESSAGE}
          />,
        ),
      );

      expect(container.textContent).toContain('200.2k → 34.1k tokens');
      expect(container.textContent).not.toContain('spawn cursor-agent ENOENT');

      // …and the message is still reachable, which is the whole point of
      // collapsing it rather than dropping it.
      act(() => {
        container
          .querySelector('button[aria-expanded]')!
          .dispatchEvent(new MouseEvent('click', { bubbles: true }));
      });
      expect(container.textContent).toContain('full stderr line 2');
    });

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
