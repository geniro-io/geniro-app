// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ErrorDetails } from './error-details';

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

describe('ErrorDetails', () => {
  it('shows the text exactly as given, line breaks included, so a copy of it is the same words', () => {
    const text = 'TypeError: boom\n    at ThreadView (thread-view.tsx:214:31)';
    act(() => root.render(<ErrorDetails text={text} />));
    expect(container.querySelector('pre')?.textContent).toBe(text);
  });

  it('keeps a long text inside its own box, which scrolls rather than growing past it', () => {
    act(() => root.render(<ErrorDetails text={'x'.repeat(4000)} />));
    const box = container.querySelector('[data-slot="error-details"]');
    expect(box?.className).toContain('overflow-auto');
    expect(box?.className).toContain('break-words');
    expect(box?.className).toContain('whitespace-pre-wrap');
  });
});
