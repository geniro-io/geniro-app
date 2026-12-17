// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { CodeBlock } from './code-block';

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

describe('CodeBlock header layout', () => {
  it('draws the language as written above the code, in the header row', () => {
    act(() =>
      root.render(
        <CodeBlock
          code="const key = 1;"
          language="typescript"
          header
          languageLabel="ts-as-written"
        />,
      ),
    );

    const block = container.querySelector('[data-slot="code-block"]');
    expect(container.textContent).toContain('ts-as-written');
    expect(block?.textContent).toContain('const key = 1;');
    expect(block?.textContent).not.toContain('ts-as-written');
  });

  it('keeps the default layout free of a language label', () => {
    act(() =>
      root.render(
        <CodeBlock
          code="const key = 1;"
          language="typescript"
          languageLabel="ts-as-written"
        />,
      ),
    );

    expect(container.textContent).not.toContain('ts-as-written');
  });
});

describe('CodeBlock Copy code on a phone', () => {
  const copyOf = (): HTMLElement | null =>
    container.querySelector('button[aria-label="Copy code"]');

  it('takes a 40px press in the header row and keeps 28px on a desktop', () => {
    act(() =>
      root.render(
        <CodeBlock code="const key = 1;" language="typescript" header />,
      ),
    );

    const copy = copyOf();
    expect(copy?.className.split(' ')).toContain('max-sm:size-touch');
    expect(copy?.className.split(' ')).toContain('size-control');
    expect(copy?.parentElement?.className.split(' ')).toContain(
      'max-sm:h-touch',
    );
    expect(copy?.parentElement?.className.split(' ')).toContain('h-[28px]');
  });

  it('stretches the floating button by an invisible box and keeps it absolutely placed', () => {
    act(() =>
      root.render(<CodeBlock code="const key = 1;" language="typescript" />),
    );

    const classes = copyOf()?.className.split(' ') ?? [];
    expect(classes).toContain('absolute');
    expect(classes).not.toContain('relative');
    expect(classes).toEqual(
      expect.arrayContaining([
        'opacity-0',
        'max-sm:opacity-100',
        'max-sm:top-0',
        'max-sm:right-[6px]',
      ]),
    );
    expect(
      container.querySelector('[data-slot="code-block"]')?.className.split(' '),
    ).toContain('max-sm:mr-touch');
    expect(classes).toEqual(
      expect.arrayContaining([
        'max-sm:after:absolute',
        'max-sm:after:h-touch',
        'max-sm:after:min-w-touch',
      ]),
    );
  });
});
