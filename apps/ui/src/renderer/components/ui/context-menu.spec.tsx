// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { stubCssZoom } from '../../__tests__/stub-css-zoom';
import { ContextMenu, useContextMenu } from './context-menu';
import type { MenuGroup } from './menu';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const mounted: { root: Root; container: HTMLElement }[] = [];

async function mount(ui: React.ReactElement): Promise<HTMLElement> {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  mounted.push({ root, container });
  await act(async () => {
    root.render(ui);
  });
  return container;
}

afterEach(() => {
  for (const { root, container } of mounted.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
});

const GROUPS: MenuGroup[] = [
  { items: [{ value: 'rename', label: 'Rename' }] },
  { items: [{ value: 'delete', label: 'Delete permanently' }] },
];

const anchorOf = (): HTMLElement | null =>
  document.querySelector('[data-slot="context-menu-anchor"]');

describe('ContextMenu', () => {
  it('draws nothing at all while it is closed', async () => {
    const container = await mount(
      <ContextMenu
        point={null}
        groups={GROUPS}
        onSelect={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    expect(container.textContent).toBe('');
    expect(anchorOf()).toBeNull();
  });

  it('draws the primitive’s rows, 40px tall on a phone', async () => {
    await mount(
      <ContextMenu
        point={{ x: 40, y: 40 }}
        groups={GROUPS}
        onSelect={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    const rows = [...document.querySelectorAll('[role="option"]')];

    expect(rows.map((row) => row.textContent)).toEqual([
      'Rename',
      'Delete permanently',
    ]);
    for (const row of rows) {
      expect(row.className.split(/\s+/)).toContain('max-sm:min-h-touch');
    }
  });

  it('parks its anchor AT the point, so the panel opens where the click was', async () => {
    // The anchor is the whole mechanism: `Menu` measures a real element, so a
    // synthetic rect would not do — and the coordinates are the only thing
    // separating this from a trigger-anchored dropdown.
    await mount(
      <ContextMenu
        point={{ x: 240, y: 96 }}
        groups={GROUPS}
        onSelect={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    const anchor = anchorOf();
    expect(anchor).not.toBeNull();
    expect(anchor!.style.left).toBe('240px');
    expect(anchor!.style.top).toBe('96px');
    // Position and size are what make it an anchor rather than a visible
    // element; the class carries both, and jsdom computes no layout.
    expect(anchor!.className).toContain('fixed');
    expect(anchor!.className).toContain('size-px');
  });

  it('parks its anchor at the point under a CSS zoom, whose fixed offsets would scale it away', async () => {
    await mount(
      <ContextMenu
        point={{ x: 240, y: 96, zoom: 0.5 }}
        groups={GROUPS}
        onSelect={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    expect(anchorOf()!.style.left).toBe('480px');
    expect(anchorOf()!.style.top).toBe('192px');
  });

  it('draws every group it is given', async () => {
    await mount(
      <ContextMenu
        point={{ x: 10, y: 10 }}
        groups={GROUPS}
        onSelect={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    expect(
      [...document.querySelectorAll('[role="option"]')].map((el) =>
        el.textContent?.trim(),
      ),
    ).toEqual(['Rename', 'Delete permanently']);
  });

  it('reports the row that was chosen', async () => {
    const onSelect = vi.fn();
    await mount(
      <ContextMenu
        point={{ x: 10, y: 10 }}
        groups={GROUPS}
        onSelect={onSelect}
        onClose={vi.fn()}
      />,
    );
    await act(async () => {
      [...document.querySelectorAll('[role="option"]')]
        .find((el) => el.textContent?.trim() === 'Delete permanently')!
        .dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(onSelect).toHaveBeenCalledWith('delete');
  });
});

describe('ContextMenu — giving focus back', () => {
  function Page({
    onPick,
  }: {
    onPick?: (value: string) => void;
  }): React.JSX.Element {
    const menu = useContextMenu();
    return (
      <>
        <input data-testid="field" />
        <button
          type="button"
          data-testid="opener"
          onClick={(event) => menu.openBelow(event.currentTarget)}>
          More
        </button>
        <div data-testid="surface" onContextMenu={menu.onContextMenu}>
          row
        </div>
        <ContextMenu
          point={menu.point}
          groups={GROUPS}
          onSelect={(value) => onPick?.(value)}
          onClose={menu.close}
        />
      </>
    );
  }

  const panel = (): Element | null =>
    document.querySelector('[data-slot="menu-panel"]');
  const opener = (container: HTMLElement): HTMLButtonElement =>
    container.querySelector<HTMLButtonElement>('[data-testid="opener"]')!;

  const pressEscape = (): void => {
    act(() => {
      document.activeElement!.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
      );
    });
  };

  it('puts focus back on the ⋯ it opened from when Escape closes it', async () => {
    const container = await mount(<Page />);
    opener(container).focus();
    await act(async () => {
      opener(container).click();
    });
    expect(document.activeElement).toBe(panel());

    pressEscape();

    expect(panel()).toBeNull();
    expect(document.activeElement).toBe(opener(container));
  });

  it('puts focus back on the trigger when a press opened it without focusing it, as on a touch screen', async () => {
    const container = await mount(<Page />);
    await act(async () => {
      opener(container).click();
    });

    pressEscape();

    expect(document.activeElement).toBe(opener(container));
  });

  it('puts focus back on the trigger once an item is picked', async () => {
    const onPick = vi.fn();
    const container = await mount(<Page onPick={onPick} />);
    opener(container).focus();
    await act(async () => {
      opener(container).click();
    });

    await act(async () => {
      [...document.querySelectorAll('[role="option"]')]
        .find((el) => el.textContent?.trim() === 'Rename')!
        .dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(onPick).toHaveBeenCalledWith('rename');
    expect(panel()).toBeNull();
    expect(document.activeElement).toBe(opener(container));
  });

  it('puts focus back where it was when a right-click opened it', async () => {
    const container = await mount(<Page />);
    const field = container.querySelector<HTMLInputElement>(
      '[data-testid="field"]',
    )!;
    field.focus();
    await act(async () => {
      container.querySelector('[data-testid="surface"]')!.dispatchEvent(
        new MouseEvent('contextmenu', {
          bubbles: true,
          cancelable: true,
          clientX: 10,
          clientY: 10,
        }),
      );
    });
    expect(document.activeElement).toBe(panel());

    pressEscape();

    expect(document.activeElement).toBe(field);
  });
});

describe('useContextMenu', () => {
  function Probe(): React.JSX.Element {
    const { point, onContextMenu, close } = useContextMenu();
    return (
      <div data-testid="surface" onContextMenu={onContextMenu}>
        <span data-testid="point">{point ? `${point.x},${point.y}` : '—'}</span>
        <button type="button" onClick={close}>
          close
        </button>
      </div>
    );
  }

  const raise = async (
    container: HTMLElement,
    x: number,
    y: number,
  ): Promise<MouseEvent> => {
    const event = new MouseEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
      clientX: x,
      clientY: y,
    });
    await act(async () => {
      container.querySelector('[data-testid="surface"]')!.dispatchEvent(event);
    });
    return event;
  };

  it('opens at the pointer and PREVENTS the platform menu', async () => {
    const container = await mount(<Probe />);
    const event = await raise(container, 42, 84);
    expect(container.querySelector('[data-testid="point"]')?.textContent).toBe(
      '42,84',
    );
    // The prevention is not tidiness: it is what stops Chromium raising the
    // WebContents `context-menu` event `main/context-menu.ts` answers, so the
    // app's own panel and the platform's can never both appear.
    expect(event.defaultPrevented).toBe(true);
  });

  it('records the CSS zoom where it was raised', async () => {
    const restore = stubCssZoom(0.5);
    try {
      function ZoomProbe(): React.JSX.Element {
        const { point, onContextMenu } = useContextMenu();
        return (
          <div data-testid="target" onContextMenu={onContextMenu}>
            <span data-testid="zoom">{point?.zoom ?? '—'}</span>
          </div>
        );
      }
      const container = await mount(<ZoomProbe />);
      await act(async () => {
        container.querySelector('[data-testid="target"]')!.dispatchEvent(
          new MouseEvent('contextmenu', {
            bubbles: true,
            cancelable: true,
            clientX: 10,
            clientY: 20,
          }),
        );
      });
      expect(container.querySelector('[data-testid="zoom"]')?.textContent).toBe(
        '0.5',
      );
    } finally {
      restore();
    }
  });

  it('closes again', async () => {
    const container = await mount(<Probe />);
    await raise(container, 1, 2);
    await act(async () => {
      container.querySelector('button')!.click();
    });
    expect(container.querySelector('[data-testid="point"]')?.textContent).toBe(
      '—',
    );
  });

  it('opens under a visible trigger, for a screen with no right-click', async () => {
    function TriggerProbe(): React.JSX.Element {
      const { point, openBelow } = useContextMenu();
      return (
        <>
          <button type="button" onClick={(e) => openBelow(e.currentTarget)}>
            more
          </button>
          <span data-testid="point">
            {point ? `${point.x},${point.y}` : '—'}
          </span>
        </>
      );
    }
    const container = await mount(<TriggerProbe />);
    const trigger = container.querySelector('button')!;
    trigger.getBoundingClientRect = () =>
      ({ left: 200, bottom: 64, top: 40, right: 228 }) as DOMRect;
    await act(async () => {
      trigger.click();
    });
    // The trigger's bottom-left corner, so the panel drops below it.
    expect(container.querySelector('[data-testid="point"]')?.textContent).toBe(
      '200,64',
    );
  });
});
