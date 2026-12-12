// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { DataState } from './load-state';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = null;
  container = null;
});

function render(
  props: Partial<React.ComponentProps<typeof DataState<string[]>>>,
): HTMLDivElement {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root!.render(
      <DataState<string[]>
        data={null}
        loading="Loading your tasks…"
        empty="No tasks yet."
        {...props}>
        {(rows) => (
          <ul>
            {rows.map((row) => (
              <li key={row}>{row}</li>
            ))}
          </ul>
        )}
      </DataState>,
    );
  });
  return container;
}

describe('DataState', () => {
  it('names what loads before the first answer, never the empty state', () => {
    const view = render({});
    const status = view.querySelector('[role="status"]');
    expect(status?.textContent).toBe('Loading your tasks…');
    expect(view.textContent).not.toContain('No tasks yet.');
  });

  it('shows the empty state only once the data came back empty', () => {
    const view = render({ data: [] });
    expect(view.querySelector('[role="status"]')).toBeNull();
    expect(view.textContent).toBe('No tasks yet.');
  });

  it('shows a failed first read as the error with Retry, not as empty', () => {
    const onRetry = vi.fn();
    const view = render({
      error: 'daemon GET /v1/tasks failed (500)',
      onRetry,
    });
    expect(view.querySelector('[role="alert"]')?.textContent).toBe(
      'daemon GET /v1/tasks failed (500)',
    );
    expect(view.textContent).not.toContain('No tasks yet.');
    const retry = [...view.querySelectorAll('button')].find(
      (button) => button.textContent === 'Retry',
    );
    act(() => retry?.click());
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('keeps data on screen through a re-read that failed', () => {
    const view = render({ data: ['Ship it'], error: 'daemon GET failed' });
    expect(view.querySelector('li')?.textContent).toBe('Ship it');
    expect(view.querySelector('[role="alert"]')).toBeNull();
    expect(view.querySelector('[role="status"]')).toBeNull();
  });

  it('draws a node loader as given, such as a skeleton', () => {
    const view = render({ loading: <div data-testid="skeleton" /> });
    expect(view.querySelector('[data-testid="skeleton"]')).not.toBeNull();
  });
});
