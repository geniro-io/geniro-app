// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { mountRoots } from '../__tests__/mount-into-document';
import { PanelResizeHandle, usePanelWidth } from './panel-resize';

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

  it('clamps to the min/max bounds', () => {
    act(() => {
      root.render(<RightPanel />);
    });
    drag(1000, 1500); // far right → would be 300 − 500
    expect(width()).toBe(240);
    drag(1000, 0); // far left → would be 240 + 1000
    expect(width()).toBe(480);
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

describe('usePanelWidth with less room than the kept size', () => {
  function TallPanel({ room }: { room: number }): React.JSX.Element {
    const { width, minWidth, maxWidth, startResize, resizeTo } = usePanelWidth({
      storageKey: 'test.tallPanelHeight',
      defaultWidth: 280,
      minWidth: 120,
      maxWidth: 900,
      handleEdge: 'left',
      room,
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

  it('shows the panel inside the room and keeps the size for a bigger window', () => {
    localStorage.setItem('test.tallPanelHeight', '700');
    act(() => {
      root.render(<TallPanel room={400} />);
    });
    expect(width()).toBe(400);
    expect(localStorage.getItem('test.tallPanelHeight')).toBe('700');

    act(() => {
      root.render(<TallPanel room={800} />);
    });
    expect(width()).toBe(700);
  });

  it('drags from the size on screen, not from the kept one', () => {
    localStorage.setItem('test.tallPanelHeight', '700');
    act(() => {
      root.render(<TallPanel room={400} />);
    });

    drag(1000, 1050);

    expect(width()).toBe(350);
    expect(localStorage.getItem('test.tallPanelHeight')).toBe('350');
  });
});
