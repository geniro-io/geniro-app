// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type View = 'more' | 'settings' | 'chats' | 'tasks';
type Kind = 'window' | 'list' | 'confirm';
type Step =
  | 'enter'
  | 'reload'
  | 'back'
  | 'forward and back'
  | 'dismiss'
  | 'pick'
  | `open ${Kind}`
  | `tab ${View}`;

interface Shown {
  view: View;
  page: boolean;
  /** Changes when the page's content is drawn anew, losing what was typed. */
  life: number;
  layers: Kind[];
}

interface PageLife {
  shown: () => Shown;
  enter: () => void;
  open: (kind: Kind) => void;
  dismiss: () => void;
  pick: () => void;
  tab: (view: View) => void;
  end: () => Promise<void>;
}

const LISTS: Record<View, string> = {
  more: '#/more',
  settings: '#/settings',
  chats: '#/chats',
  tasks: '#/tasks',
};
const PAGES: Partial<Record<View, string>> = {
  settings: '#/settings/memory',
  chats: '#/chats/one',
};
const viewAt = (hash: string): View | undefined =>
  (Object.keys(LISTS) as View[]).find((view) => hash.startsWith(LISTS[view]));

let lives = 0;

/** The phone's shell in small, on a module registry of its own, as after a reload. */
async function startPageLife(): Promise<PageLife> {
  vi.resetModules();
  const { act, useEffect, useRef, useState } = await import('react');
  const { createRoot } = await import('react-dom/client');
  const {
    afterPhoneBackSettles,
    BOTTOM_SHEET_BACK_OWNER,
    forgetSheetSteps,
    FULL_SCREEN_BACK_OWNER,
    pushViewOverPage,
    usePhoneBackEntry,
  } = await import('./use-phone-back-entry');
  const heard: [string, EventListenerOrEventListenerObject][] = [];
  const listen = window.addEventListener.bind(window);
  const listening = vi
    .spyOn(window, 'addEventListener')
    .mockImplementation(
      (
        type: string,
        listener: EventListenerOrEventListenerObject,
        options?: boolean | AddEventListenerOptions,
      ) => {
        heard.push([type, listener]);
        listen(type, listener, options);
      },
    );
  const closes = new Map<Kind, () => void>();
  const now: {
    shown: Shown;
    setLayers: (next: (layers: Kind[]) => Kind[]) => void;
    enter: () => void;
    leaveSection: () => void;
    closeThread: () => void;
    setView: (view: View) => void;
  } = {
    shown: { view: 'more', page: false, life: 0, layers: [] },
    setLayers: () => undefined,
    enter: () => undefined,
    leaveSection: () => undefined,
    closeThread: () => undefined,
    setView: () => undefined,
  };
  const drop = (kind: Kind): void =>
    now.setLayers((layers) => layers.filter((layer) => layer !== kind));

  function Layer({ kind, open }: { kind: Kind; open: boolean }): null {
    const close = usePhoneBackEntry(
      kind === 'list' ? BOTTOM_SHEET_BACK_OWNER : FULL_SCREEN_BACK_OWNER,
      open,
      () => drop(kind),
      { passWhenClosed: true, overFrame: kind !== 'list' },
    );
    useEffect(() => {
      closes.set(kind, close);
    }, [kind, close]);
    return null;
  }

  function Content({ view, page }: { view: View; page: boolean }) {
    const [life] = useState(() => ++lives);
    const [layers, setLayers] = useState<Kind[]>([]);
    now.shown = { view, page, life, layers };
    now.setLayers = setLayers;
    return (
      <>
        <Layer kind="window" open={layers.includes('window')} />
        <Layer kind="list" open={layers.includes('list')} />
        {layers.includes('confirm') ? <Layer kind="confirm" open /> : null}
      </>
    );
  }

  function Shell() {
    const [view, setView] = useState(() => viewAt(location.hash) ?? 'more');
    const [section, setSection] = useState(
      () => location.hash === PAGES.settings,
    );
    const [thread, setThread] = useState(() => location.hash === PAGES.chats);
    usePhoneBackEntry('settings', view === 'settings' && section, () =>
      setSection(false),
    );
    now.closeThread = usePhoneBackEntry(
      'chats',
      view === 'chats' && thread,
      () => setThread(false),
    );
    const page =
      (view === 'settings' && section) || (view === 'chats' && thread);
    const hash = (page ? PAGES[view] : undefined) ?? LISTS[view];
    const written = useRef('');
    useEffect(() => {
      if (hash !== location.hash) {
        history.replaceState(history.state, '', hash);
      }
      written.current = hash;
    }, [hash]);
    useEffect(() => {
      const route = (): void => {
        const next = viewAt(location.hash);
        if (location.hash === written.current || next === undefined) {
          return;
        }
        setView(next);
        if (next === 'chats') {
          setThread(location.hash === PAGES.chats);
        }
        if (next === 'settings' && location.hash === PAGES.settings) {
          setSection(true);
        }
      };
      window.addEventListener('hashchange', route);
      return () => window.removeEventListener('hashchange', route);
    }, []);
    now.setView = setView;
    now.leaveSection = () => setSection(false);
    now.enter = () =>
      view === 'settings' ? setSection(true) : setThread(true);
    return <Content key={`${view} ${page}`} view={view} page={page} />;
  }

  const container = document.body.appendChild(document.createElement('div'));
  const root = createRoot(container);
  await act(async () => root.render(<Shell />));
  const top = (): Kind => now.shown.layers.at(-1)!;
  return {
    shown: () => now.shown,
    enter: () => act(() => now.enter()),
    open: (kind) => act(() => now.setLayers((layers) => [...layers, kind])),
    dismiss: () => act(() => closes.get(top())!()),
    pick: () => act(() => drop(top())),
    tab: (view) =>
      act(() => {
        const from = now.shown;
        now.setLayers(() => []);
        forgetSheetSteps();
        afterPhoneBackSettles(() => {
          if (view !== from.view) {
            pushViewOverPage();
          } else if (view === 'chats' && from.page) {
            now.closeThread();
          }
          if (view === 'more' && from.view === 'settings') {
            now.leaveSection();
          }
          now.setView(view);
        });
      }),
    end: async () => {
      const frozen = (['pushState', 'replaceState', 'back', 'go'] as const).map(
        (name) => vi.spyOn(history, name).mockImplementation(() => undefined),
      );
      await act(async () => root.unmount());
      await pause(1);
      for (const spy of [...frozen, listening]) {
        spy.mockRestore();
      }
      container.remove();
      for (const [type, listener] of heard) {
        window.removeEventListener(type, listener);
      }
    },
  };
}

const pause = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

let page: PageLife;

async function settle(ms: number): Promise<void> {
  const { act } = await import('react');
  await act(() => pause(ms));
}

async function take(step: Step): Promise<void> {
  if (step === 'reload') {
    await page.end();
    page = await startPageLife();
  } else if (step === 'back') {
    history.back();
  } else if (step === 'forward and back') {
    history.forward();
    await settle(12);
    history.back();
  } else if (step === 'enter' || step === 'dismiss' || step === 'pick') {
    page[step]();
  } else if (step.startsWith('open ')) {
    page.open(step.slice('open '.length) as Kind);
  } else {
    page.tab(step.slice('tab '.length) as View);
  }
  await settle(12);
}

const HISTORIES: Record<string, Step[]> = {
  'a window open at a reload': ['open window', 'reload'],
  'a list open at a reload': ['open list', 'reload'],
  'a window over a list open at a reload': [
    'open list',
    'open window',
    'reload',
  ],
  'a window over a list left open on the way to another tab': [
    'open list',
    'open window',
    'tab tasks',
    'tab settings',
    'enter',
  ],
  'a list left open on the way through a chat': [
    'open list',
    'tab chats',
    'enter',
    'open list',
    'tab more',
    'tab settings',
    'enter',
  ],
  'a list used on another tab': [
    'tab tasks',
    'open list',
    'pick',
    'tab settings',
    'enter',
  ],
};

describe('the phone’s history after any mix of reloads, tabs and closed layers', () => {
  beforeEach(async () => {
    vi.spyOn(history, 'length', 'get').mockReturnValue(1);
    history.pushState(null, '', LISTS.settings);
    page = await startPageLife();
  });

  afterEach(async () => {
    await page.end();
    vi.restoreAllMocks();
  });

  const pairs = Object.keys(HISTORIES).flatMap((first) =>
    Object.keys(HISTORIES).map((second) => [first, second] as const),
  );

  it.each(pairs)(
    'closes one layer per Back and keeps what is typed under it: %s, then %s',
    async (first, second) => {
      for (const step of [
        'enter' as const,
        ...HISTORIES[first]!,
        ...HISTORIES[second]!,
      ]) {
        await take(step);
      }
      const typed = page.shown();
      expect(typed).toMatchObject({ view: 'settings', page: true, layers: [] });

      await take('open list');
      await take('dismiss');
      expect(page.shown()).toEqual(typed);
      await take('forward and back');
      expect(page.shown()).toEqual(typed);

      await take('open window');
      await take('open list');
      await take('back');
      expect(page.shown()).toEqual({ ...typed, layers: ['window'] });
      await take('open confirm');
      await take('pick');
      await take('back');
      expect(page.shown()).toEqual(typed);

      await take('open list');
      await take('pick');
      await take('back');
      expect(page.shown()).toMatchObject({ view: 'settings', page: false });
    },
  );

  it.each<[string, Step[]]>([
    [
      'with the chat’s menu left open at a reload',
      ['tab chats', 'enter', 'open list', 'reload'],
    ],
    ['with nothing left open', ['enter', 'tab chats', 'enter']],
  ])(
    'keeps the text typed in Settings when a list closes after a chat was open, %s',
    async (_, chat) => {
      for (const step of [
        ...chat,
        ...(['tab more', 'tab settings', 'enter'] as const),
      ]) {
        await take(step);
      }
      const typed = page.shown();
      expect(typed).toMatchObject({ view: 'settings', page: true });
      await take('open list');
      await take('dismiss');

      expect(page.shown()).toEqual(typed);
    },
  );

  it('stays on the screen a list was closed on, when one was left open on the screen before', async () => {
    await take('open list');
    await take('tab tasks');
    await take('open list');
    await take('dismiss');

    expect(page.shown()).toMatchObject({ view: 'tasks', layers: [] });
  });

  it('closes a list alone over a window opened again on a list left under it', async () => {
    const left =
      HISTORIES['a window over a list left open on the way to another tab']!;
    for (const step of ['enter' as const, ...left]) {
      await take(step);
    }
    await take('open window');
    await take('open list');
    await take('back');

    expect(page.shown().layers).toEqual(['window']);
  });

  it('closes a window alone over a confirmation that took the entry it left', async () => {
    await take('open window');
    await take('pick');
    await take('open confirm');
    await take('open window');
    await take('dismiss');

    expect(page.shown().layers).toEqual(['confirm']);
  });
});
