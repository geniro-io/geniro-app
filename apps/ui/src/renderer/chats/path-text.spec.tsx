// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { PathText } from './path-text';
import { ToolBodyView } from './tool-body-view';
import { shortenPath } from './tool-render';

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

const tail = (): HTMLElement | null =>
  container.querySelector('[data-slot="path-tail"]');

describe('PathText', () => {
  it('holds the last part of a path apart, so only what stands before it is cut', () => {
    act(() => root.render(<PathText text="Edit `/proj/src/panel.tsx`" />));

    expect(tail()?.textContent).toBe('/panel.tsx`');
    expect(tail()?.className.split(' ')).toContain('shrink-0');
    expect(tail()?.previousElementSibling?.textContent).toBe('Edit `/proj/src');
    expect(tail()?.previousElementSibling?.className.split(' ')).toContain(
      'text-ellipsis',
    );
    expect(container.textContent).toBe('Edit `/proj/src/panel.tsx`');
  });

  it('cuts the middle of a long file name, leaving room for what stands before it', () => {
    const text = 'Edit `/proj/src/case-phase-filing-receipts-panel.tsx`';
    act(() => root.render(<PathText text={text} />));

    expect(tail()?.textContent).toBe('eceipts-panel.tsx`');
    expect(tail()?.previousElementSibling?.className.split(' ')).toContain(
      'min-w-[3ch]',
    );
    expect(container.textContent).toBe(text);
  });

  it('keeps a directory’s name, not its trailing slash, apart', () => {
    act(() => root.render(<PathText text="/proj/src/widgets/" />));

    expect(tail()?.textContent).toBe('/widgets/');
  });

  it('draws a text with no folder as it stands', () => {
    act(() => root.render(<PathText text="Read File" />));

    expect(tail()).toBeNull();
    expect(container.textContent).toBe('Read File');
  });

  it('keeps the file name of a diff’s caption', () => {
    const path =
      '/Users/dev/Projects/acme/apps/web/src/features/case/panel.tsx';
    act(() =>
      root.render(
        <ToolBodyView
          body={{ kind: 'diff', oldText: 'a', newText: 'b', caption: path }}
        />,
      ),
    );

    expect(tail()?.textContent).toBe('/panel.tsx');
    expect(tail()?.parentElement?.textContent).toBe(shortenPath(path));
  });
});
