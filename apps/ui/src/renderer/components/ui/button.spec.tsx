// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';

import { Button } from './button';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = null;
  container = null;
});

describe('Button', () => {
  // `aria-disabled` rather than `disabled` is how a button stays hoverable so
  // the sentence saying WHY it is withheld can be read — and it has to look
  // withheld too, or it reads as live and does nothing when pressed. The base
  // carries the dimming, so this is the one place it can regress.
  it('looks withheld when aria-disabled, like a disabled one does', () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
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
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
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

  it('keeps its label in place under the spinner while busy, and takes no press', () => {
    let presses = 0;
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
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
    expect(label.className.split(/\s+/)).toContain('invisible');
    expect(button.querySelector('svg')).not.toBeNull();
    expect(button.querySelector('[data-slot="button-busy-label"]')).toBeNull();
    expect(button.getAttribute('aria-busy')).toBe('true');
    act(() => button.click());
    expect(presses).toBe(0);
  });

  it('draws the spinner and its busy words in the resting label’s cell', () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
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
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => {
      root!.render(<Button busyLabel="Pairing…">Pair this device</Button>);
    });
    const button = container.querySelector('button')!;
    expect(button.textContent).toBe('Pair this device');
    expect(button.querySelector('svg')).toBeNull();
  });

  it('draws only its label when not busy', () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => {
      root!.render(<Button>Save</Button>);
    });
    const button = container.querySelector('button')!;
    expect(button.querySelector('[data-slot="button-label"]')).toBeNull();
    expect(button.querySelector('svg')).toBeNull();
    expect(button.hasAttribute('aria-busy')).toBe(false);
    expect(button.disabled).toBe(false);
  });
});
