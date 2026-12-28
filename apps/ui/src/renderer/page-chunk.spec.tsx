// @vitest-environment jsdom
import { act, Suspense } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { pageChunk, preloadPages } from './page-chunk';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  container = document.createElement('div');
  root = createRoot(container);
});
afterEach(() => act(() => root.unmount()));

const Words = ({ text }: { text: string }): React.JSX.Element => <p>{text}</p>;

it('draws a page already read in the same commit, never through the fallback', async () => {
  const Page = pageChunk(async () => Words);
  await Page.preload();
  const waited = vi.fn(() => null);
  const Wait = (): null => waited();

  act(() =>
    root.render(
      <Suspense fallback={<Wait />}>
        <Page text="Teams" />
      </Suspense>,
    ),
  );

  expect(container.textContent).toBe('Teams');
  expect(waited).not.toHaveBeenCalled();
});

it('waits for a page not read yet, then draws it', async () => {
  const Page = pageChunk(async () => Words);
  await act(async () =>
    root.render(
      <Suspense fallback="…">
        <Page text="Teams" />
      </Suspense>,
    ),
  );
  expect(container.textContent).toBe('Teams');
});

it('reads a page once, again after a failure, and goes on to the others past one that fails', async () => {
  const load = vi
    .fn(async () => Words)
    .mockRejectedValueOnce(new Error('offline'));
  const Page = pageChunk(load);
  const other = pageChunk(async () => Words);
  const otherRead = vi.spyOn(other, 'preload');

  preloadPages([Page, other]);
  await vi.waitFor(() => expect(otherRead).toHaveBeenCalled());

  await Page.preload();
  await Page.preload();
  expect(load).toHaveBeenCalledTimes(2);
});
