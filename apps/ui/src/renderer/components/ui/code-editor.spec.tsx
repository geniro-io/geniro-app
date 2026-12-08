// @vitest-environment jsdom
import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { CodeEditor } from './code-editor';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function Editable({
  initial,
  language,
}: {
  initial: string;
  language: string | null;
}): React.JSX.Element {
  const [value, setValue] = useState(initial);
  return (
    <CodeEditor
      aria-label="Definition"
      language={language}
      value={value}
      onChange={setValue}
    />
  );
}

function type(textarea: HTMLTextAreaElement, value: string): void {
  const set = Object.getOwnPropertyDescriptor(
    HTMLTextAreaElement.prototype,
    'value',
  )!.set!;
  act(() => {
    set.call(textarea, value);
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

describe('CodeEditor', () => {
  it('colours JSON with the shared highlighter and keeps it in step as it is typed', () => {
    act(() => {
      root.render(<Editable initial='{"command": "npx"}' language="json" />);
    });
    const textarea = container.querySelector('textarea')!;
    const layer = container.querySelector<HTMLElement>(
      '[data-slot="code-editor"] [data-slot="code-block"]',
    )!;
    expect(layer.getAttribute('aria-hidden')).toBe('true');
    expect(layer.querySelector('.token.property')?.textContent).toBe(
      '"command"',
    );
    expect(layer.querySelector('.token.string')?.textContent).toBe('"npx"');

    type(textarea, '{"enabled": true}');

    expect(textarea.value).toBe('{"enabled": true}');
    expect(layer.querySelector('.token.boolean')?.textContent).toBe('true');
    expect(layer.textContent).toBe('{"enabled": true}');
  });

  it('draws the text plain where the language has no grammar', () => {
    act(() => {
      root.render(<Editable initial="plain words" language={null} />);
    });

    const layer = container.querySelector('[data-slot="code-block"]')!;
    expect(layer.querySelector('.token')).toBeNull();
    expect(layer.textContent).toBe('plain words');
  });

  it('keeps the last empty line of the text the same height in both layers', () => {
    act(() => {
      root.render(<Editable initial={'{\n}\n'} language="json" />);
    });

    expect(
      container.querySelector('[data-slot="code-block"]')!.textContent,
    ).toBe('{\n}\n ');
  });
});
