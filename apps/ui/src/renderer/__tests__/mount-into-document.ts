import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach } from 'vitest';

/**
 * The render function of a jsdom spec. Each call mounts the element into a
 * fresh container on the document, and every mount is unmounted and removed
 * after its test. Call it once at the top of the spec, outside any `describe`.
 */
export function mountIntoDocument(): (
  element: React.ReactElement,
) => HTMLDivElement {
  const mounts: { root: Root; container: HTMLDivElement }[] = [];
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
  return (element) => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    mounts.push({ root, container });
    act(() => {
      root.render(element);
    });
    return container;
  };
}
