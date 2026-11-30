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
