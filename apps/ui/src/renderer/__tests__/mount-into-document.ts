import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach } from 'vitest';

/**
 * Roots for a jsdom spec that drives `root.render` itself. Each call makes a
 * root on a fresh container attached to the document, or on the element it is
 * given, left where it is. Every root is unmounted and its element removed after
 * its test. Call it once, outside any `describe`; hooks registered above the
 * call run after that cleanup.
 */
export function mountRoots(): <E extends HTMLElement = HTMLDivElement>(
  element?: E,
) => { root: Root; container: E } {
  const mounts: { root: Root; container: HTMLElement }[] = [];
  afterEach(() => {
    act(() => {
      for (const { root } of mounts) {
        root.unmount();
      }
    });
    for (const { container } of mounts) {
      container.remove();
    }
    mounts.length = 0;
  });
  return <E extends HTMLElement = HTMLDivElement>(element?: E) => {
    const container =
      element ??
      (document.body.appendChild(
        document.createElement('div'),
      ) as Element as E);
    const root = createRoot(container);
    mounts.push({ root, container });
    return { root, container };
  };
}

/**
 * The render function of a jsdom spec: {@link mountRoots} with the element
 * rendered into the container it returns.
 */
export function mountIntoDocument(): (
  element: React.ReactNode,
) => HTMLDivElement {
  const openRoot = mountRoots();
  return (element) => {
    const { root, container } = openRoot();
    act(() => {
      root.render(element);
    });
    return container;
  };
}

/** Renders into a fresh container on the body and records its root in `roots`, for a spec that unmounts them itself. */
export function renderTracked(
  roots: Root[],
  element: React.ReactNode,
): HTMLDivElement {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  roots.push(root);
  act(() => {
    root.render(element);
  });
  return container;
}

/** {@link renderTracked} inside an async `act`, recording the container beside its root. */
export async function renderSettled(
  mounted: { root: Root; container: HTMLElement }[],
  element: React.ReactNode,
): Promise<HTMLDivElement> {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  mounted.push({ root, container });
  await act(async () => {
    root.render(element);
  });
  return container;
}
