// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { CopyableDetails, DetailsToggle, ErrorDetails } from './error-details';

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

describe('the presses behind a plain sentence take a finger on a phone', () => {
  const reach = [
    'max-sm:after:absolute',
    'max-sm:after:h-touch',
    'max-sm:after:min-w-touch',
  ];

  const textReach = [
    'max-sm:pt-[14px]',
    'max-sm:pb-[11px]',
    'max-sm:-mt-[14px]',
    'max-sm:-mb-[11px]',
    'max-sm:px-[2px]',
    'max-sm:-mx-[2px]',
  ];

  it('stretches Details and Hide details by padding the margin takes back, not by a box over their neighbours', () => {
    act(() =>
      root.render(
        <p>
          It failed. <DetailsToggle open={false} />
        </p>,
      ),
    );
    const toggle = container.querySelector('button');
    expect(toggle?.className.split(' ')).toEqual(
      expect.arrayContaining(textReach),
    );
    expect(toggle?.className.split(' ')).not.toContain('max-sm:after:absolute');
    expect(toggle?.className.split(' ')).not.toContain('relative');

    act(() =>
      root.render(
        <p>
          It failed. <DetailsToggle open />
        </p>,
      ),
    );
    expect(container.querySelector('button')?.textContent).toBe('Hide details');
    expect(container.querySelector('button')?.className.split(' ')).toEqual(
      expect.arrayContaining(textReach),
    );
  });

  it('draws the focus ring round the words of Details on a phone, not round the padded box, and as before from sm up', () => {
    act(() =>
      root.render(
        <p>
          It failed. <DetailsToggle open={false} />
        </p>,
      ),
    );
    const toggle = container.querySelector('button')!;
    expect(toggle.className.split(' ')).toEqual(
      expect.arrayContaining([
        'sm:focus-outline',
        'max-sm:focus-outline-label',
      ]),
    );
    expect(toggle.className.split(' ')).not.toContain('focus-outline');
    expect(toggle.children).toHaveLength(1);
    expect(toggle.firstElementChild?.textContent).toBe('Details');
  });

  it('stretches Copy details by an invisible box and keeps its desktop size', () => {
    act(() => root.render(<CopyableDetails text="ECONNREFUSED" />));
    const copy = container.querySelector('button[aria-label="Copy details"]');
    expect(copy?.className.split(' ')).toEqual(expect.arrayContaining(reach));
    expect(copy?.className.split(' ')).toContain('size-5');
  });
});
