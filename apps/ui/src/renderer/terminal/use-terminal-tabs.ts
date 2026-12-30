import { useReducer } from 'react';

import type { ProfileColor } from '../../shared/contracts';
import { useLatestCallback } from '../components/use-latest-callback';
import { randomId } from '../random-id';

/** Longer names are cut: a tab is a label in a strip, not a place to write. */
export const MAX_TERMINAL_TAB_NAME = 60;

/** Where a shell starts. */
export interface TerminalPlace {
  /** Null is the home folder. */
  readonly cwd: string | null;
  /** The machine the folder is on; null is this computer. */
  readonly machine: { readonly id: string; readonly name: string } | null;
}

const HOME: TerminalPlace = { cwd: null, machine: null };

export interface TerminalTab extends TerminalPlace {
  /** React identity only — each mount of the view starts its own shell. */
  readonly key: string;
  /** The user's own name for the tab; null shows the folder's name. */
  readonly name: string | null;
  /** A colour from the app's palette, or none. */
  readonly color: ProfileColor | null;
  /** Set once the shell was killed or never started, so the tab stays readable. */
  readonly exitCode: number | null;
}

export interface TerminalTabsState {
  readonly tabs: readonly TerminalTab[];
  readonly activeKey: string | null;
  /** Hiding the panel keeps every shell running; only closing a tab ends one. */
  readonly open: boolean;
}

export type TerminalTabsAction =
  | { type: 'open-tab'; key: string; place: TerminalPlace }
  | {
      type: 'open-agent';
      key: string;
      place: TerminalPlace;
      label: string;
      color: ProfileColor | null;
    }
  | { type: 'close-tab'; key: string }
  | { type: 'select'; key: string }
  | { type: 'exited'; key: string; exitCode: number }
  | { type: 'rename'; key: string; name: string }
  | { type: 'recolor'; key: string; color: ProfileColor | null }
  | { type: 'toggle'; key: string; place: TerminalPlace }
  | { type: 'toggle-folder'; key: string; place: TerminalPlace }
  | { type: 'hide' };

export const INITIAL_TERMINAL_TABS: TerminalTabsState = {
  tabs: [],
  activeKey: null,
  open: false,
};

export function terminalTabsReducer(
  state: TerminalTabsState,
  action: TerminalTabsAction,
): TerminalTabsState {
  switch (action.type) {
    case 'open-tab':
      return {
        tabs: [
          ...state.tabs,
          {
            key: action.key,
            ...placeOf(action.place),
            name: null,
            color: null,
            exitCode: null,
          },
        ],
        activeKey: action.key,
        open: true,
      };
    case 'open-agent': {
      const label = action.label.trim().slice(0, MAX_TERMINAL_TAB_NAME);
      const running = state.tabs.find(
        (tab) =>
          tab.name === label &&
          isAt(tab, action.place) &&
          tab.exitCode === null,
      );
      if (running !== undefined) {
        return { ...state, activeKey: running.key, open: true };
      }
      return {
        tabs: [
          ...state.tabs,
          {
            key: action.key,
            ...placeOf(action.place),
            name: label === '' ? null : label,
            color: action.color,
            exitCode: null,
          },
        ],
        activeKey: action.key,
        open: true,
      };
    }
    case 'close-tab': {
      const index = state.tabs.findIndex((tab) => tab.key === action.key);
      if (index === -1) {
        return state;
      }
      const tabs = state.tabs.filter((tab) => tab.key !== action.key);
      // The neighbour that slides into the closed tab's place, as a browser does.
      const activeKey =
        state.activeKey !== action.key
          ? state.activeKey
          : (tabs[Math.min(index, tabs.length - 1)]?.key ?? null);
      return { tabs, activeKey, open: state.open && tabs.length > 0 };
    }
    case 'select':
      return state.tabs.some((tab) => tab.key === action.key)
        ? { ...state, activeKey: action.key, open: true }
        : state;
    case 'exited':
      return {
        ...state,
        tabs: state.tabs.map((tab) =>
          tab.key === action.key ? { ...tab, exitCode: action.exitCode } : tab,
        ),
      };
    case 'rename': {
      // A blank name gives the tab back its folder's name rather than leaving
      // a label with nothing in it.
      const name = action.name.trim().slice(0, MAX_TERMINAL_TAB_NAME);
      return updateTab(state, action.key, { name: name === '' ? null : name });
    }
    case 'recolor':
      return updateTab(state, action.key, { color: action.color });
    case 'toggle':
      if (state.open) {
        return { ...state, open: false };
      }
      // Showing an empty panel would be a control with nothing to use, so the
      // first toggle is also the first shell.
      return state.tabs.length === 0
        ? terminalTabsReducer(state, {
            type: 'open-tab',
            key: action.key,
            place: action.place,
          })
        : { ...state, open: true };
    case 'toggle-folder': {
      if (state.open) {
        return { ...state, open: false };
      }
      const here = state.tabs.filter(
        (tab) => isAt(tab, action.place) && tab.exitCode === null,
      );
      const shown =
        here.find((tab) => tab.key === state.activeKey) ?? here.at(-1);
      return shown === undefined
        ? terminalTabsReducer(state, {
            type: 'open-tab',
            key: action.key,
            place: action.place,
          })
        : { ...state, activeKey: shown.key, open: true };
    }
    case 'hide':
      return { ...state, open: false };
  }
}

function placeOf({ cwd, machine }: TerminalPlace): TerminalPlace {
  return { cwd, machine };
}

function isAt(tab: TerminalPlace, { cwd, machine }: TerminalPlace): boolean {
  return tab.cwd === cwd && tab.machine?.id === machine?.id;
}

function updateTab(
  state: TerminalTabsState,
  key: string,
  patch: Partial<Pick<TerminalTab, 'name' | 'color'>>,
): TerminalTabsState {
  return {
    ...state,
    tabs: state.tabs.map((tab) =>
      tab.key === key ? { ...tab, ...patch } : tab,
    ),
  };
}

export interface AgentTerminal extends TerminalPlace {
  /** The tab's label, the agent's own name and role: "Tess · cursor". */
  label: string;
  /** The agent's colour, worn by its tab. */
  color: ProfileColor | null;
}

export interface TerminalTabs extends TerminalTabsState {
  openTab(place: TerminalPlace): void;
  /** Opens the agent's own tab, or shows it when it is already running. */
  openAgentTab(agent: AgentTerminal): void;
  closeTab(key: string): void;
  selectTab(key: string): void;
  markExited(key: string, exitCode: number): void;
  renameTab(key: string, name: string): void;
  setTabColor(key: string, color: ProfileColor | null): void;
  toggle(place: TerminalPlace | null): void;
  /** Hides the panel, or shows it on a shell running in `place`, started when there is none. */
  toggleFolder(place: TerminalPlace): void;
  hide(): void;
}

/** The terminal panel's tabs, held by the shell so they outlive a view switch. */
export function useTerminalTabs(): TerminalTabs {
  const [state, dispatch] = useReducer(
    terminalTabsReducer,
    INITIAL_TERMINAL_TABS,
  );
  const openTab = useLatestCallback((place: TerminalPlace) => {
    dispatch({ type: 'open-tab', key: randomId(), place });
  }, []);
  const openAgentTab = useLatestCallback((agent: AgentTerminal) => {
    dispatch({
      type: 'open-agent',
      key: randomId(),
      place: agent,
      label: agent.label,
      color: agent.color,
    });
  }, []);
  const closeTab = useLatestCallback((key: string) => {
    dispatch({ type: 'close-tab', key });
  }, []);
  const selectTab = useLatestCallback((key: string) => {
    dispatch({ type: 'select', key });
  }, []);
  const markExited = useLatestCallback((key: string, exitCode: number) => {
    dispatch({ type: 'exited', key, exitCode });
  }, []);
  const renameTab = useLatestCallback((key: string, name: string) => {
    dispatch({ type: 'rename', key, name });
  }, []);
  const setTabColor = useLatestCallback(
    (key: string, color: ProfileColor | null) => {
      dispatch({ type: 'recolor', key, color });
    },
    [],
  );
  const toggle = useLatestCallback((place: TerminalPlace | null) => {
    dispatch({ type: 'toggle', key: randomId(), place: place ?? HOME });
  }, []);
  const toggleFolder = useLatestCallback((place: TerminalPlace) => {
    dispatch({ type: 'toggle-folder', key: randomId(), place });
  }, []);
  const hide = useLatestCallback(() => {
    dispatch({ type: 'hide' });
  }, []);
  return {
    ...state,
    openTab,
    openAgentTab,
    closeTab,
    selectTab,
    markExited,
    renameTab,
    setTabColor,
    toggle,
    toggleFolder,
    hide,
  };
}

/**
 * Where "+" starts a shell: the open chat's folder, else the folder of the tab
 * on screen — someone working in a terminal wants the next one beside it — else
 * home.
 */
export function newTerminalPlace(
  chat: TerminalPlace | null,
  state: TerminalTabsState,
): TerminalPlace {
  return chat ?? state.tabs.find((tab) => tab.key === state.activeKey) ?? HOME;
}

/** What a tab is called: the user's name for it, else its folder's name and the machine it is on. */
export function terminalTabLabel(
  tab: Pick<TerminalTab, 'name' | 'cwd' | 'machine'>,
): string {
  return (
    tab.name ??
    [
      terminalTabTitle(tab.cwd),
      ...(tab.machine === null ? [] : [tab.machine.name]),
    ].join(' · ')
  );
}

/** A tab's default label: the folder's own name, which tells two tabs apart. */
export function terminalTabTitle(cwd: string | null): string {
  if (cwd === null) {
    return '~';
  }
  return cwd.split('/').filter(Boolean).pop() ?? '/';
}
