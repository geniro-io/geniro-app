// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';

import { stepsAgent } from '../__fixtures__/plugin-messages';
import { mountRoots } from '../__tests__/mount-into-document';
import { openFold, verdictOf } from '../__tests__/receipt';
import type { DaemonApis } from '../daemon-api';
import { setThemePreference } from '../theme/apply-theme';
import { SAVE_PLUGIN } from './geniro-tool';
import {
  type PluginPageUrl,
  PluginPageUrlContext,
  PluginsApiContext,
} from './plugin-page-url';
import {
  type PluginCard,
  pluginCardOf,
  PluginProposalCard,
} from './plugin-proposal-card';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const VIEW = [
  { id: 'root', component: 'Column', children: ['title'] },
  { id: 'title', component: 'Text', text: { '@path': '/data/title' } },
];

const SAVE_INPUT = {
  summary: 'Weather for the open folder',
  slug: 'weather',
  name: 'Weather',
  command: 'node weather.js',
  folders: [],
  refreshMinutes: 5,
  timeoutSeconds: 30,
  buttons: [
    { id: 'refresh', command: 'node weather.js --now', confirm: false },
    { id: 'publish', command: 'node publish.js', confirm: true },
  ],
  view: VIEW,
  sample: { title: 'Rain at noon' },
  new_string: 'name: Weather\n',
};

const CARD: PluginCard = {
  summary: 'Weather for the open folder',
  slug: 'weather',
  name: 'Weather',
  command: 'node weather.js',
  folders: [],
  refreshMinutes: 5,
  timeoutSeconds: 30,
  buttons: [
    { id: 'refresh', command: 'node weather.js --now', confirm: false },
    { id: 'publish', command: 'node publish.js', confirm: true },
  ],
  agent: null,
  schedule: null,
  managerMessage: null,
  view: VIEW,
  page: null,
  sites: [],
  files: [],
  summaryReading: null,
  places: [],
  placesKeptOff: [],
  proposalId: null,
  sample: { title: 'Rain at noon' },
  oldText: null,
  newText: 'name: Weather\n',
};

describe('pluginCardOf', () => {
  it('reads a save_plugin input into the card', () => {
    expect(pluginCardOf(SAVE_PLUGIN, SAVE_INPUT)).toEqual(CARD);
  });

  it('reads an update with the text it replaces', () => {
    expect(
      pluginCardOf(SAVE_PLUGIN, {
        ...SAVE_INPUT,
        old_string: 'name: Old\n',
      }),
    ).toEqual({ ...CARD, oldText: 'name: Old\n' });
  });

  it('refuses another tool', () => {
    expect(pluginCardOf('Write', SAVE_INPUT)).toBeNull();
  });

  it('refuses an input that does not read', () => {
    expect(pluginCardOf(SAVE_PLUGIN, null)).toBeNull();
    expect(
      pluginCardOf(SAVE_PLUGIN, { ...SAVE_INPUT, folders: 'every' }),
    ).toBeNull();
    expect(
      pluginCardOf(SAVE_PLUGIN, { ...SAVE_INPUT, refreshMinutes: '5' }),
    ).toBeNull();
    expect(
      pluginCardOf(SAVE_PLUGIN, { ...SAVE_INPUT, new_string: 42 }),
    ).toBeNull();
  });
});

let root: Root | null = null;
let container: HTMLDivElement | null = null;

interface RenderProps {
  verdict?: boolean | null;
  answer?: string | null;
  outcome?: unknown;
  onRespond?: (allow: boolean) => void;
  api?: unknown;
  /** Null on a client that may not frame an unapproved page. */
  pageUrl?: PluginPageUrl | null;
}

function renderCard(card: PluginCard, props: RenderProps = {}): HTMLDivElement {
  ({ root, container } = openRoot());
  drawCard(card, props);
  return container;
}

function drawCard(card: PluginCard, props: RenderProps = {}): void {
  act(() => {
    root?.render(
      <PluginsApiContext.Provider
        value={(props.api ?? null) as DaemonApis['plugins'] | null}>
        <PluginPageUrlContext.Provider
          value={
            props.pageUrl === undefined
              ? ({ id }) => `http://127.0.0.1:1/${id}`
              : props.pageUrl
          }>
          <PluginProposalCard
            card={card}
            verdict={props.verdict ?? null}
            answer={props.answer ?? null}
            outcome={props.outcome ?? null}
            expired={false}
            onRespond={props.onRespond ?? vi.fn()}
          />
        </PluginPageUrlContext.Provider>
      </PluginsApiContext.Provider>,
    );
  });
}

const openRoot = mountRoots();

function click(element: HTMLElement): void {
  act(() => {
    element.click();
  });
}

function buttonNamed(el: HTMLElement, text: string): HTMLButtonElement {
  const found = [...el.querySelectorAll<HTMLButtonElement>('button')].find(
    (button) => button.textContent?.trim() === text,
  );
  if (found === undefined) {
    throw new Error(`no "${text}" button`);
  }
  return found;
}

describe('PluginProposalCard', () => {
  it('shows what it runs, where it shows and how often it refreshes', () => {
    const el = renderCard(CARD);

    expect(el.textContent).toContain('node weather.js');
    expect(el.textContent).toContain('every chat');
    expect(el.textContent).toContain('stopped after 30 s');
    expect(el.textContent).toContain('on open, every 5 min while visible, ↻');
  });

  it('Approve answers true once', () => {
    const onRespond = vi.fn<(allow: boolean) => void>();
    const el = renderCard(CARD, { onRespond });

    click(buttonNamed(el, 'Approve'));

    expect(onRespond).toHaveBeenCalledTimes(1);
    expect(onRespond).toHaveBeenCalledWith(true);
  });

  it('holds Approve until each unmarked tool is ticked, and tells the daemon of the tick before the answer', async () => {
    const order: string[] = [];
    const checkPluginProposalTools = vi.fn(async () => {
      order.push('tick');
    });
    const el = renderCard(
      { ...CARD, agent: stepsAgent(), proposalId: 'p-1' },
      {
        api: { checkPluginProposalTools },
        onRespond: () => void order.push('approve'),
      },
    );
    expect(buttonNamed(el, 'Approve').disabled).toBe(true);

    click(el.querySelector<HTMLElement>('[role="checkbox"]')!);
    await act(async () => buttonNamed(el, 'Approve').click());

    expect(checkPluginProposalTools).toHaveBeenCalledWith({
      proposalId: 'p-1',
      pluginProposalToolsRequestDto: { checkedTools: ['k-search'] },
    });
    expect(order).toEqual(['tick', 'approve']);
  });

  it('does not approve when the tick could not be told, and says why', async () => {
    const onRespond = vi.fn();
    const el = renderCard(
      { ...CARD, agent: stepsAgent(), proposalId: 'p-1' },
      {
        api: {
          checkPluginProposalTools: vi
            .fn()
            .mockRejectedValue(new Error('its files are gone')),
        },
        onRespond,
      },
    );

    click(el.querySelector<HTMLElement>('[role="checkbox"]')!);
    await act(async () => buttonNamed(el, 'Approve').click());

    expect(onRespond).not.toHaveBeenCalled();
    expect(el.textContent).toContain('its files are gone');
  });

  it('says when it would run by itself and what it writes to the manager', () => {
    const el = renderCard({
      ...CARD,
      schedule: {
        on: true,
        days: ['mon', 'tue', 'wed', 'thu', 'fri'],
        times: ['08:30'],
        keptOff: false,
      },
      managerMessage: 'Day summary',
    });

    expect(el.textContent).toContain('Weekdays at 08:30');
    expect(el.textContent).toContain('Day summary');
  });

  it('says Not saved and the whole reason, folded and open, never that it was approved', () => {
    const reason =
      'Its files changed after the card was raised. Ask the agent to propose this plugin again';
    const el = renderCard(CARD, {
      verdict: true,
      outcome: 'not-saved',
      answer: reason,
    });
    const said = (): string | null | undefined =>
      el.querySelector('[data-slot="plugin-not-saved"]')?.textContent;

    const outcomeWord = el.querySelector<HTMLElement>(
      '[data-slot="receipt-verb"]',
    )!;
    expect(outcomeWord.textContent).toBe('Not saved');
    expect(outcomeWord.dataset.whole).toBe('true');
    expect(said()).toBe(reason);

    openFold(el);
    expect(verdictOf(el).dataset.outcome).toBe('no');
    expect(verdictOf(el).textContent).toContain('Not saved');
    expect(said()).toBe(reason);
    expect(el.textContent).not.toContain('You approved');
  });
});

const FOLDER_CARD: PluginCard = {
  ...CARD,
  folders: ['/Users/me/work/acme-web'],
  view: null,
  page: 'index.html',
  sites: [
    { site: 'api.github.com', isNew: false, plain: false },
    { site: 'http://metrics.acme.dev', isNew: true, plain: true },
  ],
  files: [
    {
      path: 'app.js',
      size: 2048,
      change: 'changed',
      kind: 'text',
      hidden: [],
    },
    {
      path: 'index.html',
      size: 300,
      change: 'unchanged',
      kind: 'text',
      hidden: [],
    },
  ],
  places: ['strip', 'project'],
  proposalId: 'p-1',
  oldText: 'name: Weather\n',
};

function folderApi(key: string | null) {
  return {
    previewPluginProposal: vi.fn(async () => ({
      id: 'page-1',
      key,
      sample: { ok: true },
    })),
    picturePluginPreview: vi.fn(async () => ({ png: 'AAAA', height: 200 })),
    readPluginProposalFile: vi.fn(async () => ({
      path: 'app.js',
      text: 'draw(2)',
      approvedText: 'draw(1)',
      picture: null,
      approvedPicture: null,
    })),
  };
}

const settle = (): Promise<void> => act(async () => undefined);

describe('PluginProposalCard for a plugin with a page', () => {
  it('names every site, marking the new and the unencrypted one, and every place it will stand in', () => {
    const el = renderCard(FOLDER_CARD, { api: folderApi('k') });

    const sites = [...el.querySelectorAll('li')]
      .map((item) => item.textContent ?? '')
      .filter((text) => text.includes('.com') || text.includes('.dev'));
    expect(sites).toEqual([
      'api.github.com',
      'http://metrics.acme.devNewnot encrypted',
    ]);
    expect(el.textContent).toContain('the line above the message box');
  });

  it('opens a changed file as its diff against the approved one', async () => {
    const api = folderApi('k');
    const el = renderCard(FOLDER_CARD, { api });

    const row = [...el.querySelectorAll<HTMLButtonElement>('button')].find(
      (button) => button.textContent?.includes('app.js'),
    );
    click(row!);
    await settle();

    expect(api.readPluginProposalFile).toHaveBeenCalledWith({
      proposalId: 'p-1',
      slug: 'weather',
      path: 'app.js',
    });
    expect(el.textContent).toContain('draw(1)');
    expect(el.textContent).toContain('draw(2)');
  });

  it('holds Approve while a file hides characters, until the user ticks them', () => {
    const onRespond = vi.fn<(allow: boolean) => void>();
    const el = renderCard(
      {
        ...FOLDER_CARD,
        files: [{ ...FOLDER_CARD.files[0]!, hidden: ['U+202E'] }],
      },
      { api: folderApi('k'), onRespond },
    );

    expect(buttonNamed(el, 'Approve').disabled).toBe(true);
    expect(el.textContent).toContain('U+202E');
    click(el.querySelector<HTMLElement>('[role="switch"]')!);
    click(buttonNamed(el, 'Approve'));
    expect(onRespond).toHaveBeenCalledWith(true);
  });

  it('keeps the tick while the same card is read again, and takes it back for another copy', () => {
    const api = folderApi('k');
    const card = {
      ...FOLDER_CARD,
      files: [{ ...FOLDER_CARD.files[0]!, hidden: ['U+202E'] }],
    };
    const el = renderCard(card, { api });
    click(el.querySelector<HTMLElement>('[role="switch"]')!);

    drawCard(structuredClone(card), { api });
    expect(buttonNamed(el, 'Approve').disabled).toBe(false);

    drawCard({ ...structuredClone(card), proposalId: 'p-2' }, { api });
    expect(buttonNamed(el, 'Approve').disabled).toBe(true);
  });

  it('draws the picture again in the theme the device goes over to, the old one on show meanwhile', async () => {
    const api = folderApi(null);
    const el = renderCard(FOLDER_CARD, { api });
    await settle();
    const shown = (): string | undefined =>
      el.querySelector<HTMLImageElement>('[data-slot="plugin-preview"] img')
        ?.src;
    let draw: (picture: { png: string; height: number }) => void = () => {};
    api.picturePluginPreview.mockReturnValueOnce(
      new Promise((resolve) => {
        draw = resolve;
      }),
    );

    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    act(() => setThemePreference('dark'));
    await settle();
    expect(api.picturePluginPreview).toHaveBeenLastCalledWith(
      expect.objectContaining({
        pluginPictureRequestDto: expect.objectContaining({
          theme: 'dark',
        }) as unknown,
      }),
    );
    expect(shown()).toBe('data:image/png;base64,AAAA');

    draw({ png: 'BBBB', height: 200 });
    await settle();
    expect(shown()).toBe('data:image/png;base64,BBBB');
    act(() => setThemePreference('light'));
    vi.unstubAllGlobals();
  });

  it('shows a paired device a picture and never frames the page', async () => {
    const api = folderApi(null);
    const el = renderCard(FOLDER_CARD, { api });
    await settle();

    expect(el.querySelector('iframe')).toBeNull();
    expect(api.picturePluginPreview).toHaveBeenCalledWith(
      expect.objectContaining({ previewId: 'page-1' }),
    );
    expect(
      el.querySelector<HTMLImageElement>('[data-slot="plugin-preview"] img')
        ?.src,
    ).toBe('data:image/png;base64,AAAA');
  });

  it('asks for neither a preview nor a file once it is answered: the copy is gone', async () => {
    const api = folderApi('k');
    const el = renderCard(FOLDER_CARD, { api, verdict: true });
    openFold(el);
    await settle();

    expect(api.previewPluginProposal).not.toHaveBeenCalled();
    expect(el.textContent).toContain('app.js');
    expect(
      [...el.querySelectorAll('button')].some((button) =>
        button.textContent?.includes('app.js'),
      ),
    ).toBe(false);
  });
});
