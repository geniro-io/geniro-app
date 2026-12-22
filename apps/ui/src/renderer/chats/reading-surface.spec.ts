// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { isUncovered } from './reading-surface';

const RECT = { left: 100, top: 200, width: 300, bottom: 600 } as DOMRect;

let at: (x: number, y: number) => Element | null = () => null;
let pane: HTMLElement;
let scroller: HTMLElement;
let above: HTMLElement;

beforeEach(() => {
  document.body.innerHTML =
    '<main><div id="pane"><div id="scroller"><p>row</p></div><button>Latest</button></div></main><div id="above"></div>';
  pane = document.querySelector<HTMLElement>('#pane')!;
  scroller = document.querySelector<HTMLElement>('#scroller')!;
  above = document.querySelector<HTMLElement>('#above')!;
  scroller.getBoundingClientRect = () => RECT;
  document.elementFromPoint = vi.fn((x: number, y: number) => at(x, y));
});

afterEach(() => {
  Reflect.deleteProperty(document, 'elementFromPoint');
});

it('is in sight while its rows, or its own Latest over them, are what stands there', () => {
  at = (_x, y) =>
    y > 500 ? pane.querySelector('button') : scroller.firstElementChild;
  expect(isUncovered(scroller)).toBe(true);
});

it('is out of sight under another surface, whole or at its foot alone, and off the screen', () => {
  at = () => above;
  expect(isUncovered(scroller)).toBe(false);
  at = (_x, y) => (y > 500 ? above : scroller);
  expect(isUncovered(scroller)).toBe(false);
  at = () => null;
  expect(isUncovered(scroller)).toBe(false);
});
