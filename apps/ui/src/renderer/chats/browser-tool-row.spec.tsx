// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { toolRowItem as item } from '../__tests__/tool-row-fixtures';
import type { BlockStatus } from './block-shell';
import { BrowserPaneContext } from './browser/browser-pane-context';
import { browserToolEntryOf, BrowserToolRow } from './browser-tool-row';
import type { ToolPair } from './transcript-groups';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const SERVER = 'geniro-abc12345';

function pair(
  tool: string,
  input: unknown,
  result?: { text: string; isError?: boolean },
): ToolPair {
  return {
    call: item('tool_call', {
      id: 'c1',
      name: `mcp__${SERVER}__${tool}`,
      input,
    }),
    result:
      result === undefined
        ? null
        : item('tool_result', {
            id: 'c1',
            result: result.text,
            isError: result.isError ?? false,
          }),
  };
}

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

const openPane = vi.fn();

function draw(
  source: ToolPair,
  options: { status?: BlockStatus; pane?: boolean } = {},
): void {
  const entry = browserToolEntryOf(source);
  if (entry === null) {
    throw new Error('expected a browser entry');
  }
  act(() =>
    root.render(
      <BrowserPaneContext.Provider
        value={
          options.pane === false
            ? null
            : { openPane, openUrl: vi.fn(), isOpen: () => false }
        }>
        <BrowserToolRow entry={entry} status={options.status ?? 'done'} />
      </BrowserPaneContext.Provider>,
    ),
  );
}

function line(): string {
  return (container.textContent ?? '').replace(/\s+/g, ' ').trim();
}

const showButton = (): HTMLButtonElement | undefined =>
  [...container.querySelectorAll('button')].find(
    (button) => button.textContent === 'Show in browser',
  );

describe('a browser tool row', () => {
  it('names the host it opened and hides Show in browser without a pane', () => {
    const opened = pair(
      'browser_open',
      { url: 'https://staging.acme.dev/login?x=1' },
      { text: 'Opened.\nTab: t1' },
    );
    draw(opened);
    expect(line()).toContain('Opened staging.acme.dev');
    expect(showButton()).toBeDefined();

    draw(opened, { pane: false });
    expect(line()).toContain('Opened staging.acme.dev');
    expect(showButton()).toBeUndefined();
  });

  it('opens the pane on the tab the result named', () => {
    openPane.mockClear();
    draw(
      pair(
        'browser_open',
        { url: 'http://localhost:5173' },
        { text: 'Opened.\nTab: t3' },
      ),
    );
    act(() => showButton()!.click());
    expect(openPane).toHaveBeenCalledWith('t3');
  });

  it('names what a wait waits for and how it ended', () => {
    const waited = (args: object, text: string): string => {
      draw(pair('browser_wait_for', args, { text }));
      return line();
    };

    expect(
      waited(
        { tab: 't1', text: 'Saved' },
        'Page content follows.\nMet after 2.3 s. Tab t1 shows https://a.b/ — A.',
      ),
    ).toContain('Waited for “Saved” (2.3 s)');
    expect(
      waited(
        { tab: 't1', gone: 'Loading' },
        'Page content follows.\nNot met after 15.0 s: the text "Loading" was still on the page.',
      ),
    ).toContain('Waited for “Loading” to go (not met in 15.0 s)');
    expect(
      waited({ tab: 't1', expression: 'window.ready' }, 'Met after 0.1 s.'),
    ).toContain('Waited for a condition (0.1 s)');

    draw(pair('browser_wait_for', { tab: 't1', text: 'Saved' }), {
      status: 'running',
    });
    expect(line()).toContain('Waiting for “Saved”');
  });

  it('names every condition a wait was given, however long the first', () => {
    const args = {
      tab: 't1',
      text: 'All changes saved '.repeat(12),
      gone: 'Loading',
      expression: 'window.ready',
    };
    draw(pair('browser_wait_for', args), { status: 'running' });

    expect(line()).toMatch(
      /^Waiting for “All changes saved .{40,80}…” and “Loading” to go and a condition/,
    );
    const row = container.querySelector('[data-role="browser-tool"]');
    expect(row?.querySelector('.truncate')).toBeNull();
    const tail = row?.querySelector('[data-slot="spinner"]')?.parentElement;
    expect(tail?.className).toContain('whitespace-nowrap');
    expect(tail?.textContent?.trim()).toBe('n');
  });

  it('keeps a stopped wait’s cause apart from what it waited for', () => {
    draw(
      pair(
        'browser_wait_for',
        { tab: 't1', expression: 'window.ready' },
        { text: 'The user stopped the turn.', isError: true },
      ),
      { status: 'error', pane: false },
    );

    expect(line()).toBe('Waited for a condition — The user stopped the turn.');
  });

  it('counts the cookies set and never shows a value or the typed text', () => {
    draw(
      pair(
        'browser_set_cookies',
        {
          cookies: [
            { name: 'a', value: '‹cookie›', domain: 'acme.dev' },
            { name: 'b', value: '‹cookie›', domain: 'acme.dev' },
            { name: 'c', value: '‹cookie›', domain: 'acme.dev' },
          ],
        },
        { text: 'Set.' },
      ),
    );
    expect(line()).toContain('Set 3 cookies (‹cookie› values hidden)');

    draw(
      pair(
        'browser_type',
        { tab: 't1', ref: 'e7', text: 'hunter2' },
        { text: 'ok' },
      ),
    );
    expect(line()).not.toContain('hunter2');
  });

  it('says a call waits for the user’s approval instead of claiming it opened', () => {
    draw(
      pair(
        'browser_open',
        { url: 'https://new.example/x' },
        {
          text: 'Waiting for the user to approve new.example; you will be woken with the result. Do not retry this call.',
        },
      ),
    );
    expect(line()).toContain('Asked to open new.example');
    expect(line()).toContain('waiting for approval');
    expect(line()).not.toContain('Opened');
  });

  it('shows a refusal’s reason on a failed call and a spinner on a running one', () => {
    draw(
      pair(
        'browser_click',
        { tab: 't1', ref: 'e12' },
        { text: 'ref e12 is gone — take a new snapshot', isError: true },
      ),
      { status: 'error' },
    );
    expect(line()).toContain('Clicked e12');
    expect(line()).toContain('ref e12 is gone — take a new snapshot');

    draw(pair('browser_click', { tab: 't1', ref: 'e12' }), {
      status: 'running',
    });
    expect(line()).toContain('Clicking e12');
    expect(showButton()).toBeUndefined();
  });

  it('is not a row for a tool of another server or a name it does not know', () => {
    expect(
      browserToolEntryOf({
        call: item('tool_call', {
          id: 'c1',
          name: 'mcp__geniro-feedbeef__browser_open',
          input: { url: 'https://a.b' },
        }),
        result: null,
      }),
    ).toBeNull();
    expect(
      browserToolEntryOf(pair('browser_screenshot', { tab: 't1' })),
    ).toBeNull();
  });
});
