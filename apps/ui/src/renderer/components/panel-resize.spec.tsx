// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { mountRoots } from '../__tests__/mount-into-document';
import {
  panelDragging,
  PanelResizeHandle,
  usePanelWidth,
} from './panel-resize';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  localStorage.clear();
  ({ root, container } = openRoot());
});

afterEach(() => {
  vi.restoreAllMocks();
});

const openRoot = mountRoots();

/** Frames are run by hand, so a test sees what one frame draws. */
function holdFrames(): () => void {
  const queued: FrameRequestCallback[] = [];
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
    queued.push(callback);
    return queued.length;
  });
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {
    queued.length = 0;
  });
  return () => {
    act(() => {
      for (const callback of queued.splice(0)) {
        callback(0);
      }
    });
  };
}

/** A right-side panel like the inspector: the handle sits on its LEFT edge. */
function RightPanel(): React.JSX.Element {
  const { width, minWidth, maxWidth, startResize, resizeTo } = usePanelWidth({
    storageKey: 'test.rightPanelWidth',
    defaultWidth: 300,
    minWidth: 240,
    maxWidth: 480,
    handleEdge: 'left',
  });
  return (
    <aside style={{ width }} className="relative">
      <PanelResizeHandle
        edge="left"
        label="Resize panel"
        onMouseDown={startResize}
        value={width}
        min={minWidth}
        max={maxWidth}
        onResize={resizeTo}
      />
    </aside>
  );
}

function width(): number {
  return parseInt(container.querySelector('aside')!.style.width || '0', 10);
}

function drag(fromX: number, toX: number): void {
  const handle = container.querySelector('[role="separator"]')!;
  act(() => {
    handle.dispatchEvent(
      new MouseEvent('mousedown', { bubbles: true, clientX: fromX }),
    );
    window.dispatchEvent(new MouseEvent('mousemove', { clientX: toX }));
    window.dispatchEvent(new MouseEvent('mouseup'));
  });
}

describe('usePanelWidth (left-edge handle)', () => {
  // The palette spec covers the right-edge direction; this pins the inverted
  // math of a right-side panel — dragging LEFT (away from it) widens it.
  it('widens when dragging away from the panel and persists', () => {
    act(() => {
      root.render(<RightPanel />);
    });
    expect(width()).toBe(300);

    drag(1000, 940); // 60px toward the canvas → +60
    expect(width()).toBe(360);
    expect(localStorage.getItem('test.rightPanelWidth')).toBe('360');
  });

  it('persists only on drag-end, not on every mousemove', () => {
    localStorage.setItem('test.rightPanelWidth', '300');
    act(() => {
      root.render(<RightPanel />);
    });
    const runFrame = holdFrames();
    const handle = container.querySelector('[role="separator"]')!;
    act(() => {
      handle.dispatchEvent(
        new MouseEvent('mousedown', { bubbles: true, clientX: 1000 }),
      );
      window.dispatchEvent(new MouseEvent('mousemove', { clientX: 960 })); // +40
    });
    runFrame();
    // The width tracks the drag live...
    expect(width()).toBe(340);
    // ...but localStorage is NOT written until the gesture ends. The reverted
    // bug — a [width] effect — would have flushed '340' here, mid-drag.
    expect(localStorage.getItem('test.rightPanelWidth')).toBe('300');

    act(() => {
      window.dispatchEvent(new MouseEvent('mouseup'));
    });
    expect(localStorage.getItem('test.rightPanelWidth')).toBe('340');
  });

  it('draws one width per frame however many moves it holds, and the last one on release', () => {
    const runFrame = holdFrames();
    act(() => {
      root.render(<RightPanel />);
    });
    const handle = container.querySelector('[role="separator"]')!;
    act(() => {
      handle.dispatchEvent(
        new MouseEvent('mousedown', { bubbles: true, clientX: 1000 }),
      );
      window.dispatchEvent(new MouseEvent('mousemove', { clientX: 990 }));
      window.dispatchEvent(new MouseEvent('mousemove', { clientX: 980 }));
    });
    expect(width()).toBe(300);
    expect(window.requestAnimationFrame).toHaveBeenCalledTimes(1);

    runFrame();
    expect(width()).toBe(320);

    act(() => {
      window.dispatchEvent(new MouseEvent('mousemove', { clientX: 970 }));
      window.dispatchEvent(new MouseEvent('mouseup'));
    });
    expect(width()).toBe(330);
  });

  it('says a panel is being dragged from the press until the release', () => {
    act(() => {
      root.render(<RightPanel />);
    });
    const handle = container.querySelector('[role="separator"]')!;
    act(() => {
      handle.dispatchEvent(
        new MouseEvent('mousedown', { bubbles: true, clientX: 1000 }),
      );
    });
    expect(panelDragging.get()).toBe(true);

    act(() => {
      window.dispatchEvent(new MouseEvent('mouseup'));
    });
    expect(panelDragging.get()).toBe(false);
  });

  it('clamps to the min/max bounds', () => {
    act(() => {
      root.render(<RightPanel />);
    });
    drag(1000, 1500); // far right → would be 300 − 500
    expect(width()).toBe(240);
    drag(1000, 0); // far left → would be 240 + 1000
    expect(width()).toBe(480);
  });

  it('restores the persisted width on mount', () => {
    localStorage.setItem('test.rightPanelWidth', '420');
    act(() => {
      root.render(<RightPanel />);
    });
    expect(width()).toBe(420);
  });

  it('clamps a persisted width from outside the current bounds on restore', () => {
    // Bounds can tighten between versions (or the stored value be hand-edited)
    // — restoring it raw would mount the panel outside what the handle can
    // ever drag back to.
    localStorage.setItem('test.rightPanelWidth', '9000');
    act(() => {
      root.render(<RightPanel />);
    });
    expect(width()).toBe(480);

    act(() => root.unmount());
    root = openRoot(container).root;
    localStorage.setItem('test.rightPanelWidth', '50');
    act(() => {
      root.render(<RightPanel />);
    });
    expect(width()).toBe(240);
  });
});

describe('PanelResizeHandle keyboard (window-splitter pattern)', () => {
  function key(name: string): void {
    const handle = container.querySelector('[role="separator"]')!;
    act(() => {
      handle.dispatchEvent(
        new KeyboardEvent('keydown', { key: name, bubbles: true }),
      );
    });
  }

  it('is focusable and reports its value semantics', () => {
    act(() => {
      root.render(<RightPanel />);
    });
    const handle = container.querySelector('[role="separator"]')!;
    expect(handle.getAttribute('tabindex')).toBe('0');
    expect(handle.getAttribute('aria-valuenow')).toBe('300');
    expect(handle.getAttribute('aria-valuemin')).toBe('240');
    expect(handle.getAttribute('aria-valuemax')).toBe('480');
  });

  it('arrow keys move the separator (left widens a right-side panel), clamped and persisted', () => {
    act(() => {
      root.render(<RightPanel />);
    });
    key('ArrowLeft'); // separator left → panel widens
    expect(width()).toBe(316);
    expect(localStorage.getItem('test.rightPanelWidth')).toBe('316');
    key('ArrowRight'); // separator right → back down
    expect(width()).toBe(300);
    expect(
      container
        .querySelector('[role="separator"]')!
        .getAttribute('aria-valuenow'),
    ).toBe('300');
  });

  it('Home/End jump to the bounds', () => {
    act(() => {
      root.render(<RightPanel />);
    });
    key('Home');
    expect(width()).toBe(240);
    key('End');
    expect(width()).toBe(480);
  });

  it('right-edge handle (a left-side panel): ArrowRight widens — the sign flips with the edge', () => {
    // The palette's handle sits on its RIGHT edge, so moving the separator
    // right widens the panel — the inverse of the RightPanel fixture above.
    function LeftPanel(): React.JSX.Element {
      const { width, minWidth, maxWidth, startResize, resizeTo } =
        usePanelWidth({
          storageKey: 'test.leftPanelWidth',
          defaultWidth: 240,
          minWidth: 180,
          maxWidth: 400,
          handleEdge: 'right',
        });
      return (
        <aside style={{ width }} className="relative">
          <PanelResizeHandle
            edge="right"
            label="Resize panel"
            onMouseDown={startResize}
            value={width}
            min={minWidth}
            max={maxWidth}
            onResize={resizeTo}
          />
        </aside>
      );
    }
    act(() => {
      root.render(<LeftPanel />);
    });
    key('ArrowRight');
    expect(width()).toBe(256);
    key('ArrowLeft');
    expect(width()).toBe(240);
  });
});

describe('PanelResizeHandle — double click', () => {
  function ResettablePanel(): React.JSX.Element {
    const { width, minWidth, maxWidth, startResize, resizeTo, reset } =
      usePanelWidth({
        storageKey: 'test.resettable',
        defaultWidth: 300,
        minWidth: 240,
        maxWidth: 480,
        handleEdge: 'left',
      });
    return (
      <aside style={{ width }} className="relative">
        <PanelResizeHandle
          edge="left"
          label="Resize panel"
          onMouseDown={startResize}
          value={width}
          min={minWidth}
          max={maxWidth}
          onResize={resizeTo}
          onReset={reset}
        />
      </aside>
    );
  }

  it('puts the panel back to its default width and forgets the stored one', () => {
    localStorage.setItem('test.resettable', '420');
    act(() => {
      root.render(<ResettablePanel />);
    });
    expect(width()).toBe(420);

    act(() => {
      container
        .querySelector('[role="separator"]')!
        .dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    });

    expect(width()).toBe(300);
    expect(localStorage.getItem('test.resettable')).toBeNull();
  });
});
