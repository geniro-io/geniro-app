import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { REACH_PROBE, summarizeReach } from '../lib.mjs';

function control(name, rect, { press = rect, field = false } = {}) {
  const el = {
    name,
    rect: { ...rect, right: rect.left + rect.width, bottom: rect.top + rect.height },
    press: { ...press, right: press.left + press.width, bottom: press.top + press.height },
    disabled: false,
    tagName: field ? 'INPUT' : 'BUTTON',
    getAttribute: (key) => (key === 'aria-label' ? name : null),
    checkVisibility: () => true,
    getBoundingClientRect: () => el.rect,
    closest: (selector) => (selector.includes('inert') ? null : selector.startsWith('[data-slot]') ? null : el),
    matches: () => field,
    contains: (other) => other === el,
  };
  return el;
}

function probe(controls, width = 390, height = 844) {
  const within = (r, x, y) => x >= r.left && x < r.right && y >= r.top && y < r.bottom;
  const page = {
    innerWidth: width,
    innerHeight: height,
    location: { hash: '#/chats' },
    document: {
      documentElement: { dataset: { theme: 'dark' } },
      querySelectorAll: () => controls,
      elementFromPoint: (x, y) => [...controls].reverse().find((el) => within(el.press, x, y)) ?? null,
    },
  };
  return new Function(...Object.keys(page), `return ${REACH_PROBE}`)(...Object.values(page));
}

describe('reach', () => {
  it('measures the press area a control owns, its invisible box included', () => {
    const tile = control('Search', { left: 100, top: 10, width: 28, height: 28 }, { press: { left: 94, top: 4, width: 40, height: 40 } });
    const small = control('Filter', { left: 200, top: 10, width: 28, height: 28 });
    const report = summarizeReach(probe([tile, small]));
    assert.equal(report.controls, 2);
    assert.deepEqual(report.under.map((item) => [item.name, item.press]), [['Filter', '28x28']]);
    assert.deepEqual(report.overlaps, []);
  });

  it('counts a text field apart from the controls', () => {
    const field = control('Search chats', { left: 0, top: 60, width: 300, height: 34 }, { field: true });
    const report = summarizeReach(probe([field]));
    assert.equal(report.controls, 0);
    assert.equal(report.fields, 1);
    assert.deepEqual(report.under, []);
    assert.deepEqual(report.fieldsUnder.map((item) => item.name), ['Search chats']);
  });

  it('names the box that takes a neighbour’s own edge', () => {
    const header = control('Group', { left: 0, top: 90, width: 390, height: 28 }, { press: { left: 0, top: 84, width: 390, height: 40 } });
    const row = control('First chat', { left: 0, top: 118, width: 390, height: 60 });
    const report = summarizeReach(probe([row, header]));
    assert.deepEqual(report.overlaps.map((item) => [item.name, item.takenBy]), [['First chat', ['Group']]]);
  });

  it('leaves a control drawn over another out of the overlaps', () => {
    const input = control('Search chats', { left: 0, top: 60, width: 300, height: 34 }, { field: true });
    const clear = control('Clear', { left: 270, top: 60, width: 30, height: 34 });
    assert.deepEqual(summarizeReach(probe([input, clear])).overlaps, []);
  });

  it('reports a control under another surface as covered, not as under', () => {
    const below = control('Hidden', { left: 0, top: 0, width: 20, height: 20 });
    const sheet = control('Sheet', { left: 0, top: 0, width: 390, height: 400 });
    const report = summarizeReach(probe([below, sheet]));
    assert.equal(report.covered, 1);
    assert.deepEqual(report.under.map((item) => item.name), []);
  });
});
