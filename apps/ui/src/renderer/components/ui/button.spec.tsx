// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { describe, expect, it } from 'vitest';

import { mountRoots } from '../../__tests__/mount-into-document';
import { Button } from './button';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

const openRoot = mountRoots();

describe('Button', () => {
  it('keeps its label in place under the spinner while busy, named for assistive tech, and takes no press', () => {
    let presses = 0;
    ({ root, container } = openRoot());
    act(() => {
      root!.render(
        <Button busy onClick={() => (presses += 1)}>
          Save
        </Button>,
      );
    });
    const button = container.querySelector('button')!;
    const label = button.querySelector('[data-slot="button-label"]')!;
    expect(label.textContent).toBe('Save');
    expect(label.className.split(/\s+/)).not.toContain('invisible');
    expect(label.className.split(/\s+/)).toEqual(
      expect.arrayContaining(['text-transparent', '[&>*]:opacity-0']),
    );
    expect(button.querySelector('svg')).not.toBeNull();
    expect(button.querySelector('[data-slot="button-busy-label"]')).toBeNull();
    expect(button.getAttribute('aria-busy')).toBe('true');
    act(() => button.click());
    expect(presses).toBe(0);
  });

  it('stays focusable while busy, so focus does not fall to the page', () => {
    ({ root, container } = openRoot());
    const draw = (busy: boolean): void => {
      act(() => {
        root!.render(<Button busy={busy}>Retry</Button>);
      });
    };
    draw(false);
    const button = container.querySelector('button')!;
    button.focus();
    draw(true);
    expect(button.disabled).toBe(false);
    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect(button.getAttribute('aria-busy')).toBe('true');
    expect(document.activeElement).toBe(button);
    draw(false);
    expect(button.hasAttribute('aria-disabled')).toBe(false);
    expect(document.activeElement).toBe(button);
  });

  it('submits no form while busy', () => {
    let submits = 0;
    ({ root, container } = openRoot());
    act(() => {
      root!.render(
        <form
          onSubmit={(event) => {
            event.preventDefault();
            submits += 1;
          }}>
          <Button type="submit" busy>
            Save
          </Button>
        </form>,
      );
    });
    act(() => container!.querySelector('button')!.click());
    expect(submits).toBe(0);
  });

  it('stays disabled while busy when its caller disables it', () => {
    ({ root, container } = openRoot());
    act(() => {
      root!.render(
        <Button busy disabled>
          Save
        </Button>,
      );
    });
    const button = container.querySelector('button')!;
    expect(button.disabled).toBe(true);
    expect(button.hasAttribute('aria-disabled')).toBe(false);
  });

  describe('caption', () => {
    it('draws no caption while busy, where the spinner stands over the label', () => {
      ({ root, container } = openRoot());
      act(() => {
        root!.render(
          <Button busy caption="On your Mac">
            Save
          </Button>,
        );
      });
      const button = container.querySelector('button')!;

      expect(button.querySelector('[data-slot="button-caption"]')).toBeNull();
    });
  });
});
