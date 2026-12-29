// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';

import {
  AGENTS_PANEL_COLLAPSED_FLAG,
  INSPECTOR_VIEWS,
  inspectorItemFlag,
  inspectorViewFlag,
  revealInspectorView,
  revealThreadPullRequests,
  setInspectorItem,
  setInspectorOpen,
  THREAD_PULL_REQUESTS_SETTLED_FLAG,
} from './panel-flags';
import { readThreadFlag, writeThreadFlag } from './thread-ui-memory';

let RUN = '';
let counter = 0;

const shown = (): string[] =>
  INSPECTOR_VIEWS.filter(
    (view) => readThreadFlag(RUN, inspectorViewFlag(view)) === true,
  );

beforeEach(() => {
  counter += 1;
  RUN = `run-flags-${counter}`;
});

describe('revealInspectorView', () => {
  it('leaves only the asked view shown, and opens the Details', () => {
    setInspectorOpen(RUN, false);
    revealInspectorView(RUN, 'goals');
    revealInspectorView(RUN, 'notes');

    expect(shown()).toEqual(['notes']);
    expect(readThreadFlag(RUN, AGENTS_PANEL_COLLAPSED_FLAG)).toBe(false);
  });

  it.each([
    ['agents', 'list'],
    ['progress', 'history'],
    ['notes', 'notes'],
    ['pulls', 'pulls'],
    ['plugins', 'plugins'],
  ])('opens a thread left on the old %s tab on the %s view', (tab, view) => {
    writeThreadFlag(RUN, `inspector:tab:${tab}`, true);

    expect(shown()).toEqual([view]);
  });
});

describe('setInspectorItem', () => {
  it('remembers one agent of those there are, and forgets it for the list', () => {
    const picked = (): string[] =>
      ['ada', 'grace'].filter(
        (id) => readThreadFlag(RUN, inspectorItemFlag('agents', id)) === true,
      );
    setInspectorItem(RUN, 'agents', ['ada', 'grace'], 'ada');
    setInspectorItem(RUN, 'agents', ['ada', 'grace'], 'grace');
    expect(picked()).toEqual(['grace']);

    setInspectorItem(RUN, 'agents', ['ada', 'grace'], null);
    expect(picked()).toEqual([]);
  });
});

describe('setInspectorOpen', () => {
  it('writes the shut flag and leaves the view as it was', () => {
    revealInspectorView(RUN, 'notes');

    setInspectorOpen(RUN, false);
    expect(readThreadFlag(RUN, AGENTS_PANEL_COLLAPSED_FLAG)).toBe(true);
    expect(shown()).toEqual(['notes']);
  });
});

describe('revealThreadPullRequests', () => {
  it('opens the Details on the pull requests with the settled ones unfolded', () => {
    setInspectorOpen(RUN, false);

    revealThreadPullRequests(RUN);

    expect(shown()).toEqual(['pulls']);
    expect(readThreadFlag(RUN, AGENTS_PANEL_COLLAPSED_FLAG)).toBe(false);
    expect(readThreadFlag(RUN, THREAD_PULL_REQUESTS_SETTLED_FLAG)).toBe(true);
  });
});
