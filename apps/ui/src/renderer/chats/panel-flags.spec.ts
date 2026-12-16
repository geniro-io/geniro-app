// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  AGENTS_PANEL_COLLAPSED_FLAG,
  INSPECTOR_TABS,
  inspectorTabFlag,
  revealInspectorTab,
  revealThreadPullRequests,
  setInspectorOpen,
  THREAD_PULL_REQUESTS_SETTLED_FLAG,
} from './panel-flags';
import { readThreadFlag, writeThreadFlag } from './thread-ui-memory';

let RUN = '';
let counter = 0;

const tabFlags = (): (boolean | null)[] =>
  INSPECTOR_TABS.map((tab) => readThreadFlag(RUN, inspectorTabFlag(tab)));

beforeEach(() => {
  counter += 1;
  RUN = `run-flags-${counter}`;
});

describe('revealInspectorTab', () => {
  it('sets exactly the asked tab true, the others false, and opens the inspector', () => {
    writeThreadFlag(RUN, AGENTS_PANEL_COLLAPSED_FLAG, true);
    revealInspectorTab(RUN, 'notes');

    expect(
      INSPECTOR_TABS.filter(
        (tab) => readThreadFlag(RUN, inspectorTabFlag(tab)) === true,
      ),
    ).toEqual(['notes']);
    expect(tabFlags().filter((flag) => flag === false)).toHaveLength(
      INSPECTOR_TABS.length - 1,
    );
    expect(readThreadFlag(RUN, AGENTS_PANEL_COLLAPSED_FLAG)).toBe(false);
  });

  it('moves the one true flag when another tab is revealed after', () => {
    revealInspectorTab(RUN, 'agents');
    revealInspectorTab(RUN, 'timeline');

    expect(
      INSPECTOR_TABS.filter(
        (tab) => readThreadFlag(RUN, inspectorTabFlag(tab)) === true,
      ),
    ).toEqual(['timeline']);
  });

  it('keeps the flag of the Progress tab it replaced: Timeline reads and writes inspector:tab:progress', () => {
    expect(inspectorTabFlag('timeline')).toBe('inspector:tab:progress');

    revealInspectorTab(RUN, 'timeline');
    expect(readThreadFlag(RUN, 'inspector:tab:progress')).toBe(true);

    writeThreadFlag(RUN, 'inspector:tab:progress', true);
    expect(
      INSPECTOR_TABS.filter(
        (tab) => readThreadFlag(RUN, inspectorTabFlag(tab)) === true,
      ),
    ).toEqual(['timeline']);
  });

  it('writes nothing for a null run', () => {
    const written = vi.spyOn(Storage.prototype, 'setItem');
    try {
      revealInspectorTab(null, 'notes');
      revealThreadPullRequests(null);

      expect(written).not.toHaveBeenCalled();
    } finally {
      written.mockRestore();
    }
  });
});

describe('setInspectorOpen', () => {
  it('writes the shut flag and leaves the tab flags as they were', () => {
    revealInspectorTab(RUN, 'notes');
    const before = tabFlags();

    setInspectorOpen(RUN, false);
    expect(readThreadFlag(RUN, AGENTS_PANEL_COLLAPSED_FLAG)).toBe(true);
    expect(tabFlags()).toEqual(before);

    setInspectorOpen(RUN, true);
    expect(readThreadFlag(RUN, AGENTS_PANEL_COLLAPSED_FLAG)).toBe(false);
    expect(tabFlags()).toEqual(before);
  });
});

describe('revealThreadPullRequests', () => {
  it('opens the inspector on its Pull requests tab and opens the settled fold too', () => {
    writeThreadFlag(RUN, AGENTS_PANEL_COLLAPSED_FLAG, true);
    revealInspectorTab(RUN, 'agents');

    revealThreadPullRequests(RUN);

    expect(readThreadFlag(RUN, inspectorTabFlag('pulls'))).toBe(true);
    expect(readThreadFlag(RUN, inspectorTabFlag('timeline'))).toBe(false);
    expect(readThreadFlag(RUN, inspectorTabFlag('agents'))).toBe(false);
    expect(readThreadFlag(RUN, inspectorTabFlag('notes'))).toBe(false);
    expect(readThreadFlag(RUN, AGENTS_PANEL_COLLAPSED_FLAG)).toBe(false);
    expect(readThreadFlag(RUN, THREAD_PULL_REQUESTS_SETTLED_FLAG)).toBe(true);
  });
});
