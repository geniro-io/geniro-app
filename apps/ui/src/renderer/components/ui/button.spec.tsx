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
  // `aria-disabled` rather than `disabled` is how a button stays hoverable so
  // the sentence saying WHY it is withheld can be read — and it has to look
  // withheld too, or it reads as live and does nothing when pressed. The base
  // carries the dimming, so this is the one place it can regress.
  it('looks withheld when aria-disabled, like a disabled one does', () => {
    ({ root, container } = openRoot());
    act(() => {
      root!.render(<Button aria-disabled>Send</Button>);
    });
    const button = container.querySelector('button')!;
    expect(button.className).toContain('aria-disabled:opacity-45');
    expect(button.className).toContain('aria-disabled:cursor-not-allowed');
  });

  it('does not fill a withheld ghost button on hover', () => {
    // A ghost button is drawn only by its hover fill, so a withheld one that
    // still filled looked pressable — and a phone has no tooltip to say why.
    ({ root, container } = openRoot());
    act(() => {
      root!.render(
        <Button variant="ghost" aria-disabled>
          Edit
        </Button>,
      );
    });
    // Its fill rides `is-hover`, which global.css matches only on a button
    // that is neither disabled nor aria-disabled, and never a bare `hover:`.
    const withheld = container.querySelector('button')!.className;
    expect(withheld).toContain('is-hover:bg-card');
    expect(withheld.split(/\s+/).some((c) => c.startsWith('hover:'))).toBe(
      false,
    );
  });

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

  it('gives the spinner no room of its own while busy, so the width stays the resting label’s', () => {
    ({ root, container } = openRoot());
    act(() => {
      root!.render(<Button busy>Start chat</Button>);
    });
    const button = container.querySelector('button')!;
    const spinner = button.querySelector('[data-slot="spinner"]')!;
    expect(button.className.split(/\s+/)).toContain('relative');
    expect(spinner.className.split(/\s+/)).toContain('absolute');
    expect(
      button
        .querySelector('[data-slot="button-label"]')!
        .className.split(/\s+/),
    ).toContain('contents');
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

  it('draws the spinner and its busy words in the resting label’s cell', () => {
    ({ root, container } = openRoot());
    act(() => {
      root!.render(
        <Button busy busyLabel="Pairing…">
          Pair this device
        </Button>,
      );
    });
    const button = container.querySelector('button')!;
    const label = button.querySelector('[data-slot="button-label"]')!;
    const busy = button.querySelector('[data-slot="button-busy-label"]')!;
    expect(label.textContent).toBe('Pair this device');
    expect(label.className.split(/\s+/)).toContain('invisible');
    expect(busy.textContent).toBe('Pairing…');
    expect(busy.firstElementChild?.getAttribute('data-slot')).toBe('spinner');
    for (const layer of [label, busy]) {
      expect(layer.className.split(/\s+/)).toEqual(
        expect.arrayContaining(['col-start-1', 'row-start-1']),
      );
    }
    expect(label.parentElement).toBe(busy.parentElement);
    expect(label.parentElement!.className.split(/\s+/)).toContain('grid');
  });

  it('shows its resting label alone when not busy, whatever busyLabel says', () => {
    ({ root, container } = openRoot());
    act(() => {
      root!.render(<Button busyLabel="Pairing…">Pair this device</Button>);
    });
    const button = container.querySelector('button')!;
    expect(button.textContent).toBe('Pair this device');
    expect(button.querySelector('svg')).toBeNull();
  });

  it('draws only its label when not busy', () => {
    ({ root, container } = openRoot());
    act(() => {
      root!.render(<Button>Save</Button>);
    });
    const button = container.querySelector('button')!;
    expect(button.querySelector('[data-slot="button-label"]')).toBeNull();
    expect(button.querySelector('svg')).toBeNull();
    expect(button.hasAttribute('aria-busy')).toBe(false);
    expect(button.disabled).toBe(false);
  });

  describe('caption', () => {
    it('dims the label and icon of a disabled button but not its caption', () => {
      ({ root, container } = openRoot());
      act(() => {
        root!.render(
          <Button disabled caption="On your Mac">
            <svg />
            Choose folder…
          </Button>,
        );
      });
      const button = container.querySelector('button')!;
      const label = button.querySelector('[data-slot="button-label"]')!;
      const caption = button.querySelector('[data-slot="button-caption"]')!;

      const own = button.className.split(/\s+/);
      expect(own).toContain('disabled:opacity-100');
      expect(own).not.toContain('disabled:opacity-45');
      expect(own).toContain('group/button');
      expect(label.className).toContain('group-disabled/button:opacity-45');
      expect(label.textContent).toBe('Choose folder…');
      expect(label.querySelector('svg')).not.toBeNull();
      expect(caption.textContent).toBe('On your Mac');
      expect(caption.className.split(/\s+/)).toContain('text-muted-foreground');
      expect(caption.className).not.toContain('opacity');
      expect(label.nextElementSibling).toBe(caption);
    });

    it('is a plain button without one: the whole button dims and nothing is wrapped', () => {
      ({ root, container } = openRoot());
      act(() => {
        root!.render(<Button disabled>Choose folder…</Button>);
      });
      const button = container.querySelector('button')!;

      expect(button.className.split(/\s+/)).toContain('disabled:opacity-45');
      expect(button.querySelector('[data-slot="button-label"]')).toBeNull();
      expect(button.querySelector('[data-slot="button-caption"]')).toBeNull();
      expect(button.textContent).toBe('Choose folder…');
    });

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
