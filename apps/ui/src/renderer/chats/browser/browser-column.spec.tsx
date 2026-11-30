// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ThreadUiMemoryContext, writeThreadFlag } from '../thread-ui-memory';
import { BrowserColumn, useDockedBrowserWidth } from './browser-column';
import { BROWSER_PANE_OPEN_KEY } from './browser-pane-store';

vi.mock('./browser-pane', () => ({ BrowserPane: () => null }));

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const WIDTH_KEY = 'chats.browserPaneWidth';

let container: HTMLDivElement | null = null;
let root: Root | null = null;

afterEach(() => {
  act(() => {
    root?.unmount();
  });
  container?.remove();
  container = null;
  root = null;
  localStorage.removeItem(WIDTH_KEY);
});

function DockedWidth(): React.JSX.Element {
  return <span data-slot="docked-width">{useDockedBrowserWidth()}</span>;
}

function renderColumn(runId: string): HTMLSpanElement {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root!.render(
      <ThreadUiMemoryContext.Provider value={runId}>
        <BrowserColumn narrow={false} chatTitle="Checkout" />
        <DockedWidth />
      </ThreadUiMemoryContext.Provider>,
    );
  });
  return container.querySelector('[data-slot="docked-width"]')!;
}

describe('BrowserColumn docked width', () => {
  it('publishes the width the pane takes beside the transcript', () => {
    localStorage.setItem(WIDTH_KEY, '500');
    writeThreadFlag('run-1', BROWSER_PANE_OPEN_KEY, true);

    const width = renderColumn('run-1');

    expect(width.textContent).toBe('500');
  });

  it('publishes zero while the pane is closed', () => {
    localStorage.setItem(WIDTH_KEY, '500');
    writeThreadFlag('run-2', BROWSER_PANE_OPEN_KEY, false);

    const width = renderColumn('run-2');

    expect(width.textContent).toBe('0');
  });
});
