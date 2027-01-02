import { describe, expect, it } from 'vitest';

import {
  INITIAL_TERMINAL_TABS,
  MAX_TERMINAL_TAB_NAME,
  newTerminalPlace,
  type TerminalPlace,
  terminalTabLabel,
  type TerminalTabsAction,
  terminalTabsReducer,
} from './use-terminal-tabs';

const at = (cwd: string | null): TerminalPlace => ({ cwd, machine: null });

function run(...actions: TerminalTabsAction[]) {
  return actions.reduce(terminalTabsReducer, INITIAL_TERMINAL_TABS);
}

describe('terminalTabsReducer', () => {
  it('opens a tab, selects it and shows the panel', () => {
    const state = run({ type: 'open-tab', key: 'a', place: at('/proj') });

    expect(state).toEqual({
      tabs: [
        {
          key: 'a',
          cwd: '/proj',
          machine: null,
          name: null,
          color: null,
          exitCode: null,
        },
      ],
      activeKey: 'a',
      open: true,
    });
  });

  it('starts a shell on the first toggle rather than showing an empty panel', () => {
    const state = run({ type: 'toggle', key: 'a', place: at('/proj') });

    expect(state.open).toBe(true);
    expect(state.tabs.map((tab) => tab.cwd)).toEqual(['/proj']);
  });

  it('hides and re-shows the panel without touching its tabs', () => {
    const shown = run({ type: 'open-tab', key: 'a', place: at('/proj') });
    const hidden = terminalTabsReducer(shown, {
      type: 'toggle',
      key: 'b',
      place: at('/other'),
    });
    const again = terminalTabsReducer(hidden, {
      type: 'toggle',
      key: 'c',
      place: at('/other'),
    });

    expect(hidden.open).toBe(false);
    expect(hidden.tabs).toBe(shown.tabs);
    expect(again.open).toBe(true);
    expect(again.tabs.map((tab) => tab.key)).toEqual(['a']);
  });

  it('hides an open panel from the thread’s button, and shows it on the shell already running there', () => {
    const toggle = (key: string) =>
      ({ type: 'toggle-folder', key, place: at('/proj') }) as const;
    const shown = run(toggle('a'), {
      type: 'open-tab',
      key: 'other',
      place: at('/other'),
    });
    const hidden = terminalTabsReducer(shown, toggle('b'));
    const again = terminalTabsReducer(hidden, toggle('c'));

    expect(hidden.open).toBe(false);
    expect(again).toMatchObject({ open: true, activeKey: 'a' });
    expect(again.tabs.map((tab) => tab.key)).toEqual(['a', 'other']);
  });

  it('starts a shell from the thread’s button when the one in its folder has ended', () => {
    const state = run(
      { type: 'open-tab', key: 'a', place: at('/proj') },
      { type: 'exited', key: 'a', exitCode: 0 },
      { type: 'hide' },
      { type: 'toggle-folder', key: 'b', place: at('/proj') },
    );

    expect(state).toMatchObject({ open: true, activeKey: 'b' });
  });

  it('selects the neighbour that takes a closed active tab’s place', () => {
    const state = run(
      { type: 'open-tab', key: 'a', place: at(null) },
      { type: 'open-tab', key: 'b', place: at(null) },
      { type: 'open-tab', key: 'c', place: at(null) },
      { type: 'select', key: 'b' },
      { type: 'close-tab', key: 'b' },
    );

    expect(state.tabs.map((tab) => tab.key)).toEqual(['a', 'c']);
    expect(state.activeKey).toBe('c');
  });

  it('keeps the selection when a background tab closes', () => {
    const state = run(
      { type: 'open-tab', key: 'a', place: at(null) },
      { type: 'open-tab', key: 'b', place: at(null) },
      { type: 'close-tab', key: 'a' },
    );

    expect(state.activeKey).toBe('b');
  });

  it('closes the panel with its last tab', () => {
    const state = run(
      { type: 'open-tab', key: 'a', place: at(null) },
      { type: 'close-tab', key: 'a' },
    );

    expect(state).toEqual({ tabs: [], activeKey: null, open: false });
  });

  it('records a failed exit on its own tab only', () => {
    const state = run(
      { type: 'open-tab', key: 'a', place: at(null) },
      { type: 'open-tab', key: 'b', place: at(null) },
      { type: 'exited', key: 'a', exitCode: 127 },
    );

    expect(state.tabs.map((tab) => tab.exitCode)).toEqual([127, null]);
  });
});

describe('newTerminalPlace', () => {
  const state = run(
    { type: 'open-tab', key: 'a', place: at('/work/app') },
    { type: 'open-tab', key: 'b', place: at('/work/site') },
    { type: 'select', key: 'a' },
  );

  it('opens beside the open chat first', () => {
    expect(newTerminalPlace(at('/work/chat'), state)).toEqual(at('/work/chat'));
  });

  it('opens at home with neither', () => {
    expect(newTerminalPlace(null, INITIAL_TERMINAL_TABS)).toEqual(at(null));
  });

  it('stays on the machine of the tab on screen', () => {
    const there = { cwd: '/srv/shop', machine: { id: 'm', name: 'Dev' } };
    const other = run({ type: 'open-tab', key: 'a', place: there });
    expect(newTerminalPlace(null, other)).toMatchObject(there);
  });
});

describe('a folder of the same path on another machine', () => {
  const there: TerminalPlace = {
    cwd: '/proj',
    machine: { id: 'm', name: 'Dev server' },
  };

  it('has shells of its own, and says whose they are', () => {
    const state = run(
      { type: 'open-tab', key: 'here', place: at('/proj') },
      { type: 'hide' },
      { type: 'toggle-folder', key: 'there', place: there },
      {
        type: 'open-agent',
        key: 'a',
        place: at('/proj'),
        label: 'Tess',
        color: null,
      },
      {
        type: 'open-agent',
        key: 'b',
        place: there,
        label: 'Tess',
        color: null,
      },
    );
    expect(state.tabs.map(({ key }) => key)).toEqual([
      'here',
      'there',
      'a',
      'b',
    ]);
    expect(state.tabs.slice(0, 2).map(terminalTabLabel)).toEqual([
      'proj',
      'proj · Dev server',
    ]);
  });
});

describe('naming and colouring a tab', () => {
  const two = run(
    { type: 'open-tab', key: 'a', place: at('/work/app') },
    { type: 'open-tab', key: 'b', place: at('/work/site') },
  );

  it('names one tab, trimmed, and leaves the others alone', () => {
    const state = terminalTabsReducer(two, {
      type: 'rename',
      key: 'a',
      name: '  dev server ',
    });

    expect(state.tabs.map((tab) => terminalTabLabel(tab))).toEqual([
      'dev server',
      'site',
    ]);
  });

  it('gives a tab its folder name back when renamed to nothing', () => {
    const named = terminalTabsReducer(two, {
      type: 'rename',
      key: 'a',
      name: 'dev server',
    });
    const cleared = terminalTabsReducer(named, {
      type: 'rename',
      key: 'a',
      name: '   ',
    });

    expect(cleared.tabs[0]!.name).toBeNull();
    expect(terminalTabLabel(cleared.tabs[0]!)).toBe('app');
  });

  it('trims BEFORE cutting, so leading spaces never cost the name its end', () => {
    const name = `  ${'x'.repeat(MAX_TERMINAL_TAB_NAME - 1)}y`;

    const state = terminalTabsReducer(two, { type: 'rename', key: 'a', name });

    expect(state.tabs[0]!.name).toBe(
      `${'x'.repeat(MAX_TERMINAL_TAB_NAME - 1)}y`,
    );
  });
});

describe('open-agent', () => {
  it("opens an agent's tab with its label, folder and colour, and selects it", () => {
    const state = run({
      type: 'open-agent',
      key: 'a',
      place: at('/proj/web'),
      label: 'Tess · cursor',
      color: 'green',
    });

    expect(state).toEqual({
      tabs: [
        {
          key: 'a',
          cwd: '/proj/web',
          machine: null,
          name: 'Tess · cursor',
          color: 'green',
          exitCode: null,
        },
      ],
      activeKey: 'a',
      open: true,
    });
  });

  it("shows the agent's running tab instead of opening a second one", () => {
    const state = run(
      {
        type: 'open-agent',
        key: 'a',
        place: at('/proj/web'),
        label: 'Tess',
        color: null,
      },
      {
        type: 'open-agent',
        key: 'b',
        place: at('/proj/web'),
        label: 'Tess',
        color: null,
      },
    );

    expect(state.tabs.map((tab) => tab.key)).toEqual(['a']);
    expect(state.activeKey).toBe('a');
  });

  it("opens a new tab once the agent's earlier shell has ended", () => {
    const state = run(
      {
        type: 'open-agent',
        key: 'a',
        place: at('/proj/web'),
        label: 'Tess',
        color: null,
      },
      { type: 'exited', key: 'a', exitCode: 0 },
      {
        type: 'open-agent',
        key: 'b',
        place: at('/proj/web'),
        label: 'Tess',
        color: null,
      },
    );

    expect(state.tabs.map((tab) => tab.key)).toEqual(['a', 'b']);
    expect(state.activeKey).toBe('b');
  });

  it("keeps the agent's folder apart from the thread's own tab of the same name", () => {
    const state = run(
      { type: 'open-tab', key: 'a', place: at('/proj/web') },
      {
        type: 'open-agent',
        key: 'b',
        place: at('/proj/web'),
        label: 'web',
        color: null,
      },
    );

    expect(state.tabs.map((tab) => tab.key)).toEqual(['a', 'b']);
  });
});
