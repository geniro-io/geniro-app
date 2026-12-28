// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { reloadForNewBundle } from '../stale-bundle';
import { ErrorBoundary } from './error-boundary';

const { writeClipboardMock } = vi.hoisted(() => ({
  writeClipboardMock: vi.fn(),
}));

vi.mock('../clipboard', () => ({ writeClipboard: writeClipboardMock }));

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

function Bomb(): React.JSX.Element {
  throw new Error('kaboom from a component, sk-ant-0123456789abcdef');
}

describe('ErrorBoundary', () => {
  function StaleChunk(): React.JSX.Element {
    throw new TypeError(
      'Failed to fetch dynamically imported module: http://192.168.1.5:47616/assets/Stats-3f2a.js',
    );
  }

  it('reloads ONCE for a chunk the rebuilt app no longer serves', () => {
    // A phone tab outlives the Mac's updates, so its next screen change asked
    // for a chunk of the old build and crashed here.
    sessionStorage.clear();
    const reload = vi.fn();
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    act(() => {
      root.render(
        <ErrorBoundary reload={reload}>
          <StaleChunk />
        </ErrorBoundary>,
      );
    });
    spy.mockRestore();
    expect(reload).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain('Loading the updated app');
  });

  it('waits for a reload THIS page already asked for instead of showing the error', () => {
    // vite's own event reports a missing chunk before the view renders the
    // failure, and asks for the reload first — the boundary must then read
    // that as "reloading", not as a second failure moments after one.
    sessionStorage.clear();
    const first = vi.fn();
    expect(reloadForNewBundle(first)).toBe(true);
    const reload = vi.fn();
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    act(() => {
      root.render(
        <ErrorBoundary reload={reload}>
          <StaleChunk />
        </ErrorBoundary>,
      );
    });
    spy.mockRestore();
    expect(first).toHaveBeenCalledTimes(1);
    expect(reload).not.toHaveBeenCalled();
    expect(container.textContent).toContain('Loading the updated app');
    sessionStorage.clear();
  });

  it('shows the error instead of reloading again moments after a stale-bundle reload', () => {
    // A second failure right after the reload is not a stale bundle, and
    // reloading on it would loop for good. The stamp names a DIFFERENT page:
    // the one before the reload.
    sessionStorage.setItem(
      'geniro.staleBundleReloadAt',
      JSON.stringify({ at: Date.now(), page: -1 }),
    );
    const reload = vi.fn();
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    act(() => {
      root.render(
        <ErrorBoundary reload={reload}>
          <StaleChunk />
        </ErrorBoundary>,
      );
    });
    spy.mockRestore();
    expect(reload).not.toHaveBeenCalled();
    expect(container.textContent).toContain('This page broke');
    sessionStorage.clear();
  });

  it('says the page broke instead of a blank window, and Copy details copies the error with no key in it', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    act(() => {
      root.render(
        <ErrorBoundary>
          <Bomb />
        </ErrorBoundary>,
      );
    });
    spy.mockRestore();
    expect(container.textContent).toContain('This page broke');
    expect(container.textContent).not.toContain('kaboom');

    const copy = [...container.querySelectorAll('button')].find(
      (node) => node.textContent === 'Copy details',
    );
    await act(async () => {
      copy?.click();
    });
    const copied = String(writeClipboardMock.mock.lastCall?.[0]);
    expect(copied).toMatch(/^Error: kaboom from a component/);
    expect(copied).toMatch(/\n\s+at /);
    expect(copied).not.toContain('sk-ant-0123456789abcdef');
  });

  it('draws the children again once another section is opened', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const show = (section: string): void =>
      act(() => {
        root.render(
          <ErrorBoundary resetKey={section}>
            {section === 'broken' ? <Bomb /> : <p>Works</p>}
          </ErrorBoundary>,
        );
      });
    show('broken');
    expect(container.textContent).toContain('This page broke');

    show('chats');
    spy.mockRestore();
    expect(container.textContent).toBe('Works');
  });
});
