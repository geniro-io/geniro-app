// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { afterPopstate } from '../../__tests__/after-popstate';
import { stubResizeObserver } from '../../__tests__/stub-resize-observer';
import { ZoomableImage, zoomControlState } from './image-viewer';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

// The zoom layer observes its container to know the bounds it clamps panning
// to. Every box still measures 0×0 here, so no test below asserts a SCALE —
// they pin the controls and the invariants around them.
stubResizeObserver();

const SRC = 'data:image/png;base64,AAA';

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  history.replaceState(null, '');
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function render(node: React.ReactNode): void {
  act(() => root.render(node));
}

const thumbnail = (): HTMLButtonElement | null =>
  container.querySelector('[data-slot="zoomable-image"]');

/** The viewer is portalled, so it is looked for on the DOCUMENT, not in `container`. */
const viewer = (): HTMLImageElement | null =>
  document.body.querySelector('[data-slot="image-viewer-image"]');

/** A zoom control by its accessible name — portalled with the viewer. */
const control = (label: string): HTMLButtonElement | null =>
  document.body.querySelector(
    `[data-slot="image-viewer-controls"] [aria-label="${label}"]`,
  );

function press(el: HTMLElement): void {
  act(() => {
    el.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });
}

describe('what the zoom controls offer at a given magnification', () => {
  // The component test below can only ever observe the RESTING state: jsdom
  // measures every box 0×0, so the library never leaves scale 1 there. These
  // drive the decision itself, which is where "zoom out comes back to life
  // once you have zoomed in" actually lives — replacing the predicate with a
  // constant passes every rendering assertion and fails these.
  it('offers nothing to undo at fit, and shows the fit glyph rather than 100%', () => {
    expect(zoomControlState(1)).toEqual({
      atFit: true,
      atMax: false,
      label: null,
    });
  });

  it('brings zoom-out and reset back once genuinely zoomed, and reads the scale', () => {
    expect(zoomControlState(2.5)).toEqual({
      atFit: false,
      atMax: false,
      label: '250%',
    });
  });

  it('stops offering zoom-in at the ceiling', () => {
    expect(zoomControlState(8).atMax).toBe(true);
    expect(zoomControlState(7.9).atMax).toBe(false);
  });
});

describe('an image the user can open', () => {
  it('opens the same bytes at full size when pressed', () => {
    render(<ZoomableImage src={SRC} alt="a shot" />);

    press(thumbnail()!);

    // The SAME source, not a second fetch: the thumbnail already holds the
    // decoded bytes, and re-reading them would make opening a picture cost a
    // daemon round trip the app has already paid for.
    expect(viewer()?.getAttribute('src')).toBe(SRC);
  });

  it('caps its height against the VIEWPORT, never a percentage', () => {
    // REPORTED on a long screenshot: "I see only its middle part and can't
    // move it." The cap was `min(78vh,100%)`, and that percentage is measured
    // against the zoom library's own content div, which is `height:
    // fit-content` — an indefinite basis, so it never resolves and the browser
    // drops the WHOLE declaration. MEASURED in a real browser on a 600×4000
    // picture in a 577px window: computed `min(450.06px, 100%)`, rendered at
    // the full 4000px, wrapper `clientHeight` 4000. Its `overflow: hidden`
    // then showed a slice of the middle, and the drag was dead too, since at
    // rest the library bounds the content against a wrapper `fit-content` had
    // made exactly as tall as it.
    //
    // The class IS the whole of the correction, and jsdom computes no layout,
    // so this pins the class — the same trade `object-contain` above makes.
    render(<ZoomableImage src={SRC} alt="a shot" />);

    press(thumbnail()!);

    const cap = /max-h-\[([^\]]+)\]/.exec(viewer()?.className ?? '');
    expect(cap?.[1]).toBeDefined();
    expect(cap![1]).not.toContain('%');
  });

  it('closes on Escape', () => {
    // Pins the reuse of `Dialog`'s modal contract rather than a bespoke
    // overlay: an image filling the window with no way out but a mouse is the
    // classic lightbox failure.
    render(<ZoomableImage src={SRC} alt="a shot" />);
    press(thumbnail()!);

    act(() => {
      document.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
      );
    });

    expect(viewer()).toBeNull();
  });

  it('leaves a right-click alone, so the app can offer Copy Image over it', () => {
    // REPORTED as the open picture not being "воспринимается как изображение":
    // right-clicking it produced no menu at all. macOS raises the context menu
    // FROM this mousedown, and `main/context-menu.ts` builds Copy Image off the
    // `context-menu` event Chromium then emits — so a prevented default is a
    // picture with no menu. The zoom layer prevents it for every button it will
    // pan with, and it pans with the right one unless told otherwise.
    render(<ZoomableImage src={SRC} alt="a shot" />);
    press(thumbnail()!);

    const down = new MouseEvent('mousedown', {
      bubbles: true,
      cancelable: true,
      button: 2,
    });
    act(() => {
      viewer()!.dispatchEvent(down);
    });

    expect(down.defaultPrevented).toBe(false);
  });

  it('keeps the picture in the HIT TEST, against its own zoom library', () => {
    // The other half of the same defect, and the half the panning fix above
    // does not reach: the library injects `…_content__… img { pointer-events:
    // none }`, so Chromium reported its own content DIV as the right-click's
    // target and the menu was built for `mediaType: 'none'` — empty, therefore
    // invisible. Driven over CDP in the running app before and after: the
    // event's target went from DIV to IMG.
    //
    // The CLASS is the whole of the mechanism — its one declaration lives in
    // `styles/global.css`, unlayered and double-classed so it can beat the
    // vendor rule, which no Tailwind utility can — and jsdom computes no
    // cascade, so the class is the only thing a spec here can hold.
    render(<ZoomableImage src={SRC} alt="a shot" />);
    press(thumbnail()!);

    expect(viewer()!.classList.contains('image-viewer-picture')).toBe(true);
  });

});

describe('an image opened straight from the transcript', () => {
  const close = (): HTMLButtonElement | null =>
    document.body.querySelector('[aria-label="Close"]');

  it('offers a 44px ✕ inside the safe area and closes on the platform’s Back', async () => {
    render(<ZoomableImage src={SRC} alt="Before" />);
    await act(async () => {
      press(thumbnail()!);
    });

    expect(close()?.className).toContain('size-[44px]');
    expect(document.body.querySelector('[role="dialog"]')!.className).toContain(
      'env(safe-area-inset-top)',
    );

    await afterPopstate(() => history.back(), 'the platform back');

    expect(viewer()).toBeNull();
  });

  it('closes on Escape through the same history entry', async () => {
    render(<ZoomableImage src={SRC} alt="Before" />);
    await act(async () => {
      press(thumbnail()!);
    });

    await afterPopstate(() => {
      document.body.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
      );
    }, 'Escape');

    expect(viewer()).toBeNull();
  });
});
