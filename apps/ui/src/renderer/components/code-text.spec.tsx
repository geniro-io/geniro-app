// @vitest-environment jsdom
import { act } from 'react';
import { describe, expect, it } from 'vitest';

import { mountRoots } from '../__tests__/mount-into-document';
import { CodeText } from './code-text';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const openRoot = mountRoots();

function render(text: string): HTMLDivElement {
  const { root, container } = openRoot();
  act(() => {
    root.render(<CodeText text={text} />);
  });
  return container;
}

describe('CodeText', () => {
  it('draws a backticked command as code that breaks between words only', () => {
    const el = render('Run `cursor-agent update --channel cursor` now.');

    const code = el.querySelector('code')!;
    expect(code.textContent).toBe('cursor-agent update --channel cursor');
    expect([...code.children].map((word) => word.textContent)).toEqual([
      'cursor-agent',
      'update',
      '--channel',
      'cursor',
    ]);
    expect(el.textContent).toBe(
      'Run cursor-agent update --channel cursor now.',
    );
  });

  it('keeps a hyphenated word whole, and lets one too long for a line wrap', () => {
    const el = render(
      'Run `cursor-agent` on `/very/long/path/without/a/single/space`',
    );

    const [command, path] = [...el.querySelectorAll('code > span')];
    expect(command!.className).toContain('whitespace-nowrap');
    expect(path!.className).toContain('wrap-anywhere');
    expect(path!.className).not.toContain('whitespace-nowrap');
  });

  it('leaves a backtick nothing closes as text', () => {
    const el = render("make: `foo' needed by bar");

    expect(el.querySelector('code')).toBeNull();
    expect(el.textContent).toBe("make: `foo' needed by bar");
  });
});
