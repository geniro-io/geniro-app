// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';

import { followTrigger, panelFloor, uncappedRect } from './panel-placement';

describe('followTrigger', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    document.body.replaceChildren();
  });

  it('measures again when a box around the trigger moved it with no window resize, and only then', () => {
    const observed: Element[] = [];
    let notify = (): void => undefined;
    let disconnected = false;
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: () => void) {
          notify = callback;
        }
        observe(element: Element): void {
          observed.push(element);
        }
        disconnect(): void {
          disconnected = true;
        }
      },
    );
    const column = document.createElement('div');
    const trigger = document.createElement('button');
    column.append(trigger);
    document.body.append(column);
    let left = 76;
    trigger.getBoundingClientRect = () =>
      ({ left, top: 10, width: 38, height: 24 }) as DOMRect;
    const measure = vi.fn();

    const stop = followTrigger(
      () => null,
      measure,
      () => trigger,
    );

    expect(observed).toEqual(expect.arrayContaining([trigger, column]));
    notify();
    expect(measure).not.toHaveBeenCalled();
    left = 356;
    notify();
    notify();
    expect(measure).toHaveBeenCalledTimes(1);
    stop();
    expect(disconnected).toBe(true);
  });

  it('measures again when a restyled box around the trigger moved it, and not otherwise', async () => {
    const delivered = (): Promise<void> =>
      new Promise((resolve) => {
        setTimeout(resolve, 0);
      });
    const panel = document.createElement('div');
    const trigger = document.createElement('button');
    panel.append(trigger);
    document.body.append(panel);
    let left = 149;
    trigger.getBoundingClientRect = () =>
      ({ left, top: 425, width: 240, height: 48 }) as DOMRect;
    const measure = vi.fn();
    const stop = followTrigger(
      () => null,
      measure,
      () => trigger,
    );

    panel.style.color = 'red';
    await delivered();
    expect(measure).not.toHaveBeenCalled();
    left = 429;
    panel.style.left = '429px';
    await delivered();
    expect(measure).toHaveBeenCalledTimes(1);
    stop();
    left = 10;
    panel.style.left = '10px';
    await delivered();
    expect(measure).toHaveBeenCalledTimes(1);
  });
});

describe('followTrigger, while a box around the trigger glides to its new place', () => {
  it('measures the place it lands on, never one on the way', async () => {
    const delivered = (): Promise<void> =>
      new Promise((resolve) => {
        setTimeout(resolve, 0);
      });
    const node = document.createElement('div');
    const trigger = document.createElement('button');
    node.append(trigger);
    document.body.append(node);
    let top = 429;
    trigger.getBoundingClientRect = () =>
      ({ left: 266, top, width: 64, height: 30 }) as DOMRect;
    let land = (): void => undefined;
    const glide = {
      transitionProperty: 'transform',
      finished: new Promise<void>((resolve) => {
        land = resolve;
      }),
    };
    let gliding = [glide];
    node.getAnimations = () => gliding as unknown as Animation[];
    const measured: number[] = [];
    const stop = followTrigger(
      () => null,
      () => measured.push(top),
      () => trigger,
    );

    top = -119;
    node.style.transform = 'translate(0, 40px)';
    await delivered();
    expect(measured).toEqual([]);

    top = 310;
    gliding = [];
    land();
    await delivered();
    expect(measured).toEqual([310]);
    stop();
    document.body.replaceChildren();
  });
});

describe('uncappedRect', () => {
  it('measures with the cap lifted, putting the cap and the scroll back', () => {
    const panel = document.createElement('div');
    const pane = document.createElement('div');
    panel.append(pane);
    panel.style.maxHeight = '200px';
    Object.defineProperty(pane, 'scrollHeight', { value: 400 });
    Object.defineProperty(pane, 'clientHeight', { value: 200 });
    pane.scrollTop = 120;
    panel.getBoundingClientRect = () => {
      const lifted = panel.style.maxHeight === '';
      // A browser clamps a scroller that no longer overflows.
      if (lifted) {
        pane.scrollTop = 0;
      }
      return { height: lifted ? 400 : 200 } as DOMRect;
    };

    expect(uncappedRect(panel).height).toBe(400);
    expect(panel.style.maxHeight).toBe('200px');
    expect(pane.scrollTop).toBe(120);
  });
});

describe('panelFloor', () => {
  function standTabBar(rect: Partial<DOMRect>): void {
    const bar = document.createElement('nav');
    bar.setAttribute('data-slot', 'bottom-tab-bar');
    bar.getBoundingClientRect = () =>
      ({ top: 0, bottom: 0, left: 0, right: 0, height: 0, ...rect }) as DOMRect;
    document.body.appendChild(bar);
  }

  afterEach(() => {
    document.body.replaceChildren();
  });

  it("is the top of the phone's tab bar while it stands", () => {
    standTabBar({ top: window.innerHeight - 48, height: 48 });

    expect(panelFloor()).toBe(window.innerHeight - 48);
  });

  it('ignores a tab bar that takes no room, as the one hidden from sm up', () => {
    standTabBar({ top: 0, height: 0 });

    expect(panelFloor()).toBe(window.innerHeight);
  });

  it('never reaches below the window bottom', () => {
    standTabBar({ top: window.innerHeight + 40, height: 48 });

    expect(panelFloor()).toBe(window.innerHeight);
  });
});

describe('panelFloor beside the tab bar', () => {
  afterEach(() => {
    document.body.replaceChildren();
  });

  const bar = (): HTMLElement => {
    const nav = document.createElement('nav');
    nav.setAttribute('data-slot', 'bottom-tab-bar');
    nav.getBoundingClientRect = () => ({ top: 500, height: 48 }) as DOMRect;
    document.body.append(nav);
    return nav;
  };

  it('ends above a bar in sight, and not above one held out of sight for the keyboard', () => {
    const nav = bar();
    expect(panelFloor()).toBe(500);

    nav.setAttribute('data-held', '');

    expect(panelFloor()).toBe(window.innerHeight);
  });
});
