// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { DaemonHandle } from '../../shared/contracts';
import {
  aKnowledgeDocument,
  aKnowledgeHead,
  aKnowledgeRevision,
} from '../__fixtures__/knowledge';
import { createPreloadStub } from '../__fixtures__/preload-stub';
import { aProject } from '../__fixtures__/projects';
import { mountRoots } from '../__tests__/mount-into-document';
import { NoticeHost, NoticeHostProvider } from '../components/action-notice';
import type * as daemonApiModule from '../daemon-api';
import type { DaemonClient } from '../daemon-client';
import type * as knowledgeDocHeadModule from './knowledge-doc-head';

vi.stubEnv('TZ', 'UTC');

const knowledgeApi = vi.hoisted(() => ({
  listKnowledge: vi.fn(),
  knowledgeCounts: vi.fn(),
  readKnowledge: vi.fn(),
  createKnowledge: vi.fn(),
  updateKnowledge: vi.fn(),
  previewKnowledgeMove: vi.fn(),
  moveKnowledge: vi.fn(),
  listKnowledgeRevisions: vi.fn(),
  readKnowledgeRevision: vi.fn(),
  approveKnowledgeRevision: vi.fn(),
  rejectKnowledgeRevision: vi.fn(),
  restoreKnowledgeRevision: vi.fn(),
  archiveKnowledge: vi.fn(),
  restoreKnowledge: vi.fn(),
  indexKnowledge: vi.fn(),
  searchOnlyKnowledge: vi.fn(),
  deleteKnowledge: vi.fn(),
  archiveAndDeleteKnowledge: vi.fn(),
  exportKnowledge: vi.fn(),
}));
const projectsApi = vi.hoisted(() => ({ listProjects: vi.fn() }));
const teamsApi = vi.hoisted(() => ({
  listTeams: vi.fn(),
  listTeamRuns: vi.fn(),
}));
const chatsApi = vi.hoisted(() => ({ listChats: vi.fn() }));

const renders = vi.hoisted(() => ({ editHead: 0 }));

vi.mock('./knowledge-doc-head', async (importOriginal) => {
  const actual = await importOriginal<typeof knowledgeDocHeadModule>();
  return {
    ...actual,
    KnowledgeEditHead: (
      props: Parameters<typeof actual.KnowledgeEditHead>[0],
    ) => {
      renders.editHead += 1;
      return actual.KnowledgeEditHead(props);
    },
  };
});

vi.mock('../daemon-api', async (importOriginal) => ({
  ...(await importOriginal<typeof daemonApiModule>()),
  createDaemonApis: () => ({
    knowledge: knowledgeApi,
    projects: projectsApi,
    teams: teamsApi,
    chats: chatsApi,
  }),
}));

const { Knowledge } = await import('./Knowledge');

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const handle: DaemonHandle = {
  host: '127.0.0.1',
  port: 1,
  token: 't',
  version: '1',
  startedAt: '2026-01-01T00:00:00.000Z',
};

const STALE = new Error(
  'daemon PATCH /v1/knowledge/d1 failed (409): {"code":"KNOWLEDGE_STALE","message":"the document changed"}',
);
const PROPOSAL_STALE = new Error(
  'daemon POST /v1/knowledge/revisions/r1/approve failed (409): {"code":"PROPOSAL_STALE","message":"moved on"}',
);

let root: Root | null = null;
let container: HTMLDivElement | null = null;
let changed: ((event: unknown) => void)[] = [];
let projectsChanged: ((event: { textsOnly: boolean }) => void)[] = [];

const client = {
  onKnowledgeChanged: (listener: (event: unknown) => void) => {
    changed.push(listener);
    return () => {
      changed = changed.filter((held) => held !== listener);
    };
  },
  onReconnect: () => () => undefined,
  onProjectsChanged: (listener: (event: { textsOnly: boolean }) => void) => {
    projectsChanged.push(listener);
    return () => {
      projectsChanged = projectsChanged.filter((held) => held !== listener);
    };
  },
} as unknown as DaemonClient;

async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
  });
}

function stubWidth(kind: 'phone' | 'tablet' | 'desktop'): void {
  const matches = (query: string): boolean =>
    kind === 'phone'
      ? query.includes('639') || query.includes('1023')
      : kind === 'tablet' && query.includes('1023');
  window.matchMedia = ((query: string) => ({
    matches: matches(query),
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  })) as unknown as typeof window.matchMedia;
}

const knowledgePage = (
  props: Partial<React.ComponentProps<typeof Knowledge>>,
): React.JSX.Element => (
  <NoticeHostProvider>
    <Knowledge
      handle={handle}
      client={client}
      place={null}
      onPlaceChange={() => undefined}
      request={null}
      onRequestHandled={() => undefined}
      onDocumentShown={() => undefined}
      remote={false}
      {...props}
    />
    <NoticeHost />
  </NoticeHostProvider>
);

const noticed = (el: HTMLElement): string | undefined =>
  el.querySelector('[data-slot="action-notice-title"]')?.textContent;

async function mount(
  props: Partial<React.ComponentProps<typeof Knowledge>> = {},
): Promise<HTMLDivElement> {
  ({ root, container } = openRoot());
  await act(async () => {
    root!.render(knowledgePage(props));
  });
  await settle();
  return container;
}

function button(el: ParentNode, name: string): HTMLButtonElement {
  const found = [...el.querySelectorAll('button')].find(
    (candidate) =>
      candidate.textContent?.trim() === name ||
      candidate.getAttribute('aria-label') === name ||
      candidate.title === name,
  );
  if (!found) {
    throw new Error(`no button ${name}`);
  }
  return found;
}

async function press(el: ParentNode, name: string): Promise<void> {
  await act(async () => {
    button(el, name).click();
  });
  await settle();
}

const dialog = (): HTMLElement => {
  const found = document.querySelector<HTMLElement>('[role="dialog"]');
  if (found === null) {
    throw new Error('no dialog open');
  }
  return found;
};

async function type(
  input: HTMLInputElement | HTMLTextAreaElement,
  value: string,
): Promise<void> {
  await act(async () => {
    const proto =
      input instanceof HTMLTextAreaElement
        ? HTMLTextAreaElement.prototype
        : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

async function chooseMore(el: HTMLElement, label: string): Promise<void> {
  await act(async () => {
    button(pane(el), 'More').click();
  });
  await act(async () => {
    [
      ...document.querySelectorAll<HTMLElement>(
        '[role="menuitem"], [role="option"]',
      ),
    ]
      .find((item) => item.textContent === label)
      ?.click();
  });
  await settle();
}

const refusedWith = (code: string, message: string, status = 409): Error =>
  new Error(
    `daemon POST /v1/knowledge/d1 failed (${status}): ${JSON.stringify({ code, message })}`,
  );

async function pressTab(el: ParentNode, name: string): Promise<void> {
  const found = [...el.querySelectorAll<HTMLElement>('[role="tab"]')].find(
    (tab) => tab.textContent?.startsWith(name),
  );
  if (found === undefined) {
    throw new Error(`no tab ${name}`);
  }
  await act(async () => {
    found.click();
  });
  await settle();
}

const pane = (el: HTMLElement): HTMLElement =>
  el.querySelector<HTMLElement>('[data-slot="knowledge-pane"]')!;

const rows = (el: HTMLElement): HTMLElement[] => [
  ...el.querySelectorAll<HTMLElement>('[data-slot="knowledge-row"]'),
];

async function openRow(el: HTMLElement, index = 0): Promise<void> {
  await act(async () => {
    rows(el)[index]!.click();
  });
  await settle();
}

const page = (
  documents = [aKnowledgeHead()],
  next: string | null = null,
  meaningNote: string | null = null,
) => ({ documents, next, meaningNote });

const applied = (rev: number, over = {}) =>
  aKnowledgeRevision({
    id: `rev-${rev}`,
    status: 'applied',
    rev,
    baseRev: rev - 1,
    decidedAt: null,
    source: {
      actor: 'user',
      runId: null,
      memberId: null,
      agentKind: null,
      model: null,
    },
    ...over,
  });

function proposeChange(over = {}): void {
  knowledgeApi.readKnowledge.mockResolvedValue(
    aKnowledgeDocument({ pending: 1 }),
  );
  knowledgeApi.listKnowledgeRevisions.mockResolvedValue({
    revisions: [aKnowledgeRevision(), applied(7)],
  });
  knowledgeApi.readKnowledgeRevision.mockImplementation(
    async ({ revisionId }: { revisionId: string }) =>
      revisionId === 'r1' ? aKnowledgeRevision(over) : applied(7),
  );
}

beforeEach(() => {
  changed = [];
  projectsChanged = [];
  window.geniro = createPreloadStub();
  Object.values(knowledgeApi).forEach((mock) => mock.mockReset());
  chatsApi.listChats.mockReset().mockResolvedValue([]);
  teamsApi.listTeamRuns.mockReset().mockResolvedValue([]);
  knowledgeApi.listKnowledge.mockResolvedValue(page());
  knowledgeApi.knowledgeCounts.mockResolvedValue({
    places: [],
    active: 1,
    waiting: 0,
  });
  knowledgeApi.readKnowledge.mockResolvedValue(aKnowledgeDocument());
  knowledgeApi.listKnowledgeRevisions.mockResolvedValue({ revisions: [] });
  knowledgeApi.readKnowledgeRevision.mockResolvedValue(applied(7));
  knowledgeApi.deleteKnowledge.mockResolvedValue({ deleted: true });
  knowledgeApi.archiveAndDeleteKnowledge.mockResolvedValue({ deleted: true });
  projectsApi.listProjects.mockResolvedValue([
    aProject({ id: 'p1', name: 'Atlas' }),
  ]);
  teamsApi.listTeams.mockResolvedValue([
    {
      slug: 'delivery',
      name: 'Delivery',
      portrait: [{ id: 'm1', name: 'Mira' }],
    },
  ]);
});

afterEach(() => {
  document.body.replaceChildren();
  delete (window as { matchMedia?: unknown }).matchMedia;
});

const openRoot = mountRoots();

describe('Knowledge — the list', () => {
  it('keeps the active list when the read of the new documents waiting fails', async () => {
    knowledgeApi.listKnowledge.mockImplementation(
      async ({ status }: { status?: string }) => {
        if (status === 'waiting') {
          throw new Error('daemon GET /v1/knowledge failed (500): boom');
        }
        return page();
      },
    );
    const el = await mount();

    expect(el.textContent).toContain('Release checklist');
  });

  it('shows the picked place on the chip and asks the daemon for it', async () => {
    const el = await mount({ place: 'project:p1' });

    expect(button(el, 'Place').textContent).toContain('Atlas');
    expect(knowledgeApi.listKnowledge).toHaveBeenCalledWith(
      expect.objectContaining({ place: 'project:p1', status: 'active' }),
    );
  });

  it('says there are no documents, with one New document button in the empty state', async () => {
    knowledgeApi.listKnowledge.mockResolvedValue(page([]));
    const el = await mount();
    const list = el.querySelector<HTMLElement>('[data-slot="knowledge-list"]')!;

    expect(list.textContent).toContain('No documents yet');
    expect(
      [...list.querySelectorAll('button')].filter((candidate) =>
        candidate.textContent?.includes('New document'),
      ),
    ).toHaveLength(1);
  });

  it('says a failed read and retries it', async () => {
    let failing = true;
    knowledgeApi.listKnowledge.mockImplementation(
      async ({ status }: { status?: string }) => {
        if (status === 'active' && failing) {
          throw new Error('boom');
        }
        return page();
      },
    );
    const el = await mount();
    expect(el.textContent).toContain('boom');
    failing = false;

    await press(el, 'Retry');

    expect(el.textContent).not.toContain('boom');
    expect(el.textContent).toContain('Release checklist');
  });

  it('reads again when a knowledge write lands', async () => {
    const el = await mount();
    knowledgeApi.listKnowledge.mockResolvedValue(
      page([aKnowledgeHead({ title: 'Fresh page' })]),
    );

    await act(async () => {
      changed.forEach((listener) => listener({ documentId: 'other' }));
    });
    await settle();

    expect(el.textContent).toContain('Fresh page');
  });

  it('loads the next page by its cursor', async () => {
    knowledgeApi.listKnowledge.mockImplementation(
      async ({ status, cursor }: { status?: string; cursor?: string }) =>
        status === 'active' && cursor === undefined
          ? page([aKnowledgeHead()], 'c2')
          : page([], null),
    );
    const el = await mount();
    await press(el, 'Load more');

    expect(knowledgeApi.listKnowledge).toHaveBeenLastCalledWith(
      expect.objectContaining({ cursor: 'c2' }),
    );
  });

  describe('a document an agent reads after the list was drawn', () => {
    const read = '2026-11-05T10:00:00.000Z';
    const readTimes = (el: HTMLElement): (string | undefined)[] =>
      rows(el).map((row) => /(Never read|Read )/.exec(row.innerHTML)?.[1]);

    it('says so in its row once the document is opened, as the document does', async () => {
      knowledgeApi.listKnowledge.mockResolvedValue(
        page([aKnowledgeHead(), aKnowledgeHead({ id: 'd2', title: 'Second' })]),
      );
      const el = await mount();
      knowledgeApi.readKnowledge.mockResolvedValue(
        aKnowledgeDocument({ lastReadAt: read }),
      );
      await openRow(el);

      expect(readTimes(el)).toEqual(['Read ', 'Never read']);
    });

    it('says so for every row, the pages loaded since included, when a phone goes back to the list', async () => {
      stubWidth('phone');
      let lastReadAt: string | null = null;
      const store = (): ReturnType<typeof aKnowledgeHead>[] => [
        aKnowledgeHead({ lastReadAt }),
        aKnowledgeHead({ id: 'd2', title: 'Second', lastReadAt }),
        aKnowledgeHead({ id: 'd3', title: 'Third', lastReadAt }),
      ];
      knowledgeApi.listKnowledge.mockImplementation(
        async ({ status, cursor }: { status?: string; cursor?: string }) =>
          status !== 'active'
            ? page([])
            : cursor === undefined
              ? page(store().slice(0, 2), 'c2')
              : page(store().slice(2)),
      );
      const el = await mount();
      await press(el, 'Load more');
      await openRow(el);
      lastReadAt = read;
      await press(pane(el), 'Back');
      await act(async () => {
        window.dispatchEvent(new PopStateEvent('popstate'));
      });
      await settle();

      expect(readTimes(el)).toEqual(['Read ', 'Read ', 'Read ']);
    });
  });

  it('waits for the typing to pause, then searches once for the whole word', async () => {
    const el = await mount();
    const input = el.querySelector<HTMLInputElement>(
      '[aria-label="Search documents"]',
    )!;
    knowledgeApi.listKnowledge.mockClear();
    await type(input, 'r');
    await type(input, 're');
    await type(input, 'rel');
    await act(
      () =>
        new Promise((resolve) => {
          setTimeout(resolve, 300);
        }),
    );

    const queries = (
      knowledgeApi.listKnowledge.mock.calls as [{ q?: string }][]
    )
      .map(([query]) => query.q)
      .filter((word) => word !== undefined);
    expect(queries).toEqual(['rel', 'rel']);
  });
});

describe('Knowledge — documents by place', () => {
  const inTeam = (id: string, title: string, over = {}) =>
    aKnowledgeHead({ id, title, place: 'team:delivery', ...over });
  const group = (el: HTMLElement, name: string): HTMLElement =>
    el.querySelector<HTMLElement>(
      `[data-slot="knowledge-group"][aria-label="${name}"]`,
    )!;
  const titles = (el: ParentNode): (string | null)[] =>
    [...el.querySelectorAll('[data-slot="knowledge-row-title"]')].map(
      (title) => title.textContent,
    );

  beforeEach(() => {
    localStorage.clear();
    knowledgeApi.knowledgeCounts.mockResolvedValue({
      places: [
        { place: 'global', active: 1, waiting: 0, documents: 1 },
        { place: 'project:p1', active: 1, waiting: 0, documents: 3 },
        { place: 'team:delivery', active: 60, waiting: 0, documents: 60 },
      ],
      active: 62,
      waiting: 0,
    });
    knowledgeApi.listKnowledge.mockImplementation(
      async ({ status, place }: { status?: string; place?: string }) =>
        page(
          status !== 'active'
            ? []
            : [
                aKnowledgeHead({ id: 'g', title: 'Branches', place: 'global' }),
                inTeam('t2', 'Delivery — PR watch'),
                aKnowledgeHead({ id: 'p', title: 'Atlas: stand' }),
                inTeam('t1', 'Delivery — Board card'),
              ].filter((row) => place === undefined || row.place === place),
        ),
    );
  });

  it('lists every place under its name with the store’s own count, each title without the place in it', async () => {
    const el = await mount();

    expect(
      [...el.querySelectorAll('[data-slot="knowledge-group"]')].map((section) =>
        section.getAttribute('aria-label'),
      ),
    ).toEqual(['Atlas', 'Delivery', 'Global']);
    expect(titles(group(el, 'Delivery'))).toEqual(['Board card', 'PR watch']);
    expect(
      group(el, 'Delivery').querySelector('[data-slot="knowledge-group-count"]')
        ?.textContent,
    ).toBe('60');
    expect(rows(group(el, 'Delivery'))[0]?.title).toBe('Delivery — Board card');
  });

  it('says how many of all documents the picked place holds, and Show all leaves it', async () => {
    const onPlaceChange = vi.fn();
    const el = await mount({ place: 'global', onPlaceChange });
    const list = el.querySelector<HTMLElement>('[data-slot="knowledge-list"]')!;

    expect(list.querySelector('[role="status"]')?.textContent).toBe(
      'Only Global: 1 of 62 documents',
    );
    expect(button(list, 'All').textContent).toBe('All1');
    expect(el.querySelector('header')?.textContent).not.toMatch(/\d/);
    await press(list, 'Show all');
    expect(onPlaceChange).toHaveBeenCalledWith(null);
  });

  it('keeps a folded place folded on the next visit, and unfolds it for a document a link opens', async () => {
    const first = await mount();
    await act(async () => {
      group(first, 'Delivery').querySelector('button')!.click();
    });
    expect(titles(group(first, 'Delivery'))).toEqual([]);

    const again = await mount();
    expect(titles(group(again, 'Delivery'))).toEqual([]);

    knowledgeApi.readKnowledge.mockResolvedValue(
      aKnowledgeDocument({ id: 't1' }),
    );
    const linked = await mount({ request: { documentId: 't1' } });
    expect(titles(group(linked, 'Delivery'))).toEqual([
      'Board card',
      'PR watch',
    ]);
  });

  it('draws no figure while the list could not be read', async () => {
    knowledgeApi.listKnowledge.mockImplementation(
      async ({ status }: { status?: string }) => {
        if (status === 'active') {
          throw new Error('boom');
        }
        return page([]);
      },
    );
    const el = await mount();

    expect(button(el, 'All').textContent).toBe('All');
    expect(
      el.querySelector('[data-slot="knowledge-list"]')?.textContent,
    ).toContain('boom');
  });
});

describe('Knowledge — the open document', () => {
  it('marks the pressed row and stands in for the document until it is read, on a phone with a way back', async () => {
    stubWidth('phone');
    knowledgeApi.readKnowledge.mockReturnValue(new Promise(() => {}));
    const el = await mount();
    await openRow(el);

    expect(el.querySelector('[data-slot="knowledge-loading"]')).not.toBeNull();
    await press(el, 'Back');
    await act(async () => {
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(rows(el)).toHaveLength(1);
  });

  it('still opens the pressed document when a write to the one before it lands meanwhile', async () => {
    knowledgeApi.listKnowledge.mockResolvedValue(
      page([aKnowledgeHead(), aKnowledgeHead({ id: 'd2', title: 'Second' })]),
    );
    const el = await mount();
    await openRow(el);
    let answer = (_document: unknown): void => undefined;
    knowledgeApi.readKnowledge.mockImplementation(({ id }: { id: string }) =>
      id === 'd2'
        ? new Promise((resolve) => {
            answer = resolve;
          })
        : Promise.resolve(aKnowledgeDocument()),
    );
    await openRow(el, 1);
    expect(rows(el)[1]?.getAttribute('aria-current')).toBe('true');
    await act(async () => {
      changed.forEach((listener) => listener({ documentId: 'd1' }));
    });
    await act(async () => {
      answer(aKnowledgeDocument({ id: 'd2', title: 'Second' }));
    });
    await settle();

    expect(
      pane(el).querySelector('[data-slot="knowledge-doc-head"]')?.textContent,
    ).toContain('Second');
  });

  it('lists the document in every new chat by its switch, and keeps the tab', async () => {
    knowledgeApi.readKnowledge.mockResolvedValue(
      aKnowledgeDocument({ approvedAt: null }),
    );
    const el = await mount();
    await openRow(el);
    const listing = (): HTMLButtonElement =>
      pane(el).querySelector<HTMLButtonElement>('[role="switch"]')!;
    expect(listing().getAttribute('aria-checked')).toBe('false');
    expect(pane(el).textContent).toContain('Agents working in Atlas');

    knowledgeApi.readKnowledge.mockResolvedValue(aKnowledgeDocument());
    await act(async () => {
      listing().click();
    });
    await settle();

    expect(knowledgeApi.indexKnowledge).toHaveBeenCalledExactlyOnceWith({
      id: 'd1',
    });
    expect(listing().getAttribute('aria-checked')).toBe('true');
    expect(noticed(el)).toBe('Listed in new chats: Release checklist');

    knowledgeApi.searchOnlyKnowledge.mockRejectedValue(
      refusedWith('INTERNAL', 'The disk is full.', 500),
    );
    await act(async () => {
      listing().click();
    });
    await settle();
    expect(listing().getAttribute('aria-checked')).toBe('true');
    expect(pane(el).querySelector('[role="alert"]')?.textContent).toBe(
      'The disk is full.',
    );
  });

  it('formats a document nobody reviewed, says that a part is left out, and shows the source to the byte', async () => {
    const body =
      '# Rules\n\n- **Never** push\n\n<!-- for agents -->\n\n![shot](/tmp/a.png) ![far](https://x.test/b.png)\n\n[spec]: https://x.test/spec\n';
    knowledgeApi.readKnowledge.mockResolvedValue(
      aKnowledgeDocument({ approvedAt: null, body }),
    );
    const el = await mount();
    await openRow(el);

    expect(pane(el).querySelector('li strong')?.textContent).toBe('Never');
    expect(pane(el).textContent).toContain('<!-- for agents -->');
    expect(pane(el).textContent).toContain('Part of the source is not shown');
    expect(pane(el).querySelector('img')).toBeNull();
    expect(pane(el).querySelector('[data-slot="knowledge-raw"]')).toBeNull();
    await press(pane(el), 'Show source');

    expect(
      pane(el).querySelector('[data-slot="knowledge-raw"]')?.textContent,
    ).toBe(body);
    expect(pane(el).textContent).not.toContain('Part of the source');
  });

  it('opens a row in the pane beside the list and reports it for the address bar', async () => {
    const onDocumentShown = vi.fn();
    const el = await mount({ onDocumentShown });
    await openRow(el);

    expect(el.querySelector('[data-slot="knowledge-list"]')).not.toBeNull();
    expect(pane(el).textContent).toContain('Before you start');
    expect(onDocumentShown).toHaveBeenLastCalledWith('d1');
  });

  it('offers Restore instead of Edit on an archived document, and says nobody reads it', async () => {
    knowledgeApi.readKnowledge.mockResolvedValue(
      aKnowledgeDocument({ status: 'archived' }),
    );
    const el = await mount();
    await openRow(el);

    expect(() => button(pane(el), 'Edit')).toThrow();
    expect(button(pane(el), 'Restore')).toBeDefined();
    expect(
      pane(el).querySelector('[data-slot="knowledge-about"]')?.textContent,
    ).toContain('Nobody while it is archived');
    expect(pane(el).querySelector('[role="switch"]')).toBeNull();
    await press(pane(el), 'Restore');
    expect(knowledgeApi.restoreKnowledge).toHaveBeenCalledWith({ id: 'd1' });
  });

  it('leaves Export as Markdown out of the menu on a paired device', async () => {
    const el = await mount({ remote: true });
    await openRow(el);
    await act(async () => {
      button(pane(el), 'More').click();
    });

    expect(document.body.textContent).not.toContain('Export as Markdown');
  });

  it('archives from the more menu', async () => {
    const el = await mount();
    await openRow(el);
    await act(async () => {
      button(pane(el), 'More').click();
    });
    await act(async () => {
      [
        ...document.querySelectorAll<HTMLElement>(
          '[role="menuitem"], [role="option"]',
        ),
      ]
        .find((item) => item.textContent === 'Archive')
        ?.click();
    });
    await settle();

    expect(knowledgeApi.archiveKnowledge).toHaveBeenCalledWith({ id: 'd1' });
  });

  it('deletes an archived document only after the confirm that says nothing can be undone', async () => {
    knowledgeApi.readKnowledge.mockResolvedValue(
      aKnowledgeDocument({ status: 'archived' }),
    );
    const el = await mount();
    await openRow(el);
    await chooseMore(el, 'Delete…');
    expect(dialog().textContent).toContain('Delete “Release checklist”?');
    expect(dialog().textContent).toContain('This cannot be undone.');
    expect(() => button(dialog(), 'Archive instead')).toThrow();
    expect(knowledgeApi.deleteKnowledge).not.toHaveBeenCalled();
    await press(dialog(), 'Delete');

    expect(knowledgeApi.deleteKnowledge).toHaveBeenCalledWith({ id: 'd1' });
    expect(knowledgeApi.archiveAndDeleteKnowledge).not.toHaveBeenCalled();
    expect(noticed(el)).toBe('Deleted Release checklist');
    expect(
      pane(el).querySelector('[data-slot="knowledge-doc-head"]'),
    ).toBeNull();
  });

  describe('deleting an active document', () => {
    const shown = aKnowledgeDocument({ place: 'project:p1', rev: 7 });
    const sent = (document: typeof shown) => ({
      id: 'd1',
      archiveAndDeleteKnowledgeDto: {
        rev: document.rev,
        place: document.place,
        handle: document.handle,
        indexed: document.approvedAt !== null,
      },
    });

    it.each(['desktop', 'phone'] as const)(
      'asks once on a %s, naming the document and what goes, then deletes it in one request',
      async (width) => {
        stubWidth(width);
        knowledgeApi.readKnowledge.mockResolvedValue(shown);
        knowledgeApi.listKnowledgeRevisions.mockResolvedValue({
          revisions: [7, 6, 5, 4, 3, 2, 1].map((rev) => applied(rev)),
        });
        const el = await mount();
        await openRow(el);
        await chooseMore(el, 'Delete…');

        expect(dialog().textContent).toContain('Delete “Release checklist”?');
        expect(dialog().textContent).toContain('all 7 versions go for good');
        expect(dialog().textContent).toContain('This cannot be undone.');
        expect(knowledgeApi.archiveAndDeleteKnowledge).not.toHaveBeenCalled();
        await press(dialog(), 'Delete');

        expect(
          knowledgeApi.archiveAndDeleteKnowledge,
        ).toHaveBeenCalledExactlyOnceWith(sent(shown));
        expect(knowledgeApi.archiveKnowledge).not.toHaveBeenCalled();
        expect(knowledgeApi.deleteKnowledge).not.toHaveBeenCalled();
        expect(document.querySelector('[role="dialog"]')).toBeNull();
        expect(el.querySelector('[data-slot="knowledge-doc-head"]')).toBeNull();
        expect(noticed(el)).toBe('Deleted Release checklist');
      },
    );

    it('archives instead from the same question, and Undo puts the document back', async () => {
      knowledgeApi.readKnowledge.mockResolvedValue(shown);
      const el = await mount();
      await openRow(el);
      await chooseMore(el, 'Delete…');
      knowledgeApi.readKnowledge.mockResolvedValue({
        ...shown,
        status: 'archived',
      });
      await press(dialog(), 'Archive instead');

      expect(document.querySelector('[role="dialog"]')).toBeNull();
      expect(knowledgeApi.archiveKnowledge).toHaveBeenCalledExactlyOnceWith({
        id: 'd1',
      });
      expect(knowledgeApi.archiveAndDeleteKnowledge).not.toHaveBeenCalled();
      expect(noticed(el)).toBe('Archived Release checklist');
      expect(button(pane(el), 'Restore')).toBeDefined();

      knowledgeApi.readKnowledge.mockResolvedValue(shown);
      await press(el, 'Undo');

      expect(knowledgeApi.restoreKnowledge).toHaveBeenCalledExactlyOnceWith({
        id: 'd1',
      });
      expect(button(pane(el), 'Edit')).toBeDefined();
    });

    it('says in the dialog why the archive failed, and over the document why Undo did', async () => {
      const full = refusedWith('INTERNAL', 'The disk is full.', 500);
      knowledgeApi.readKnowledge.mockResolvedValue(shown);
      knowledgeApi.archiveKnowledge.mockRejectedValueOnce(full);
      knowledgeApi.restoreKnowledge.mockRejectedValueOnce(full);
      const el = await mount();
      await openRow(el);
      await chooseMore(el, 'Delete…');
      await press(dialog(), 'Archive instead');
      expect(dialog().querySelector('[role="alert"]')?.textContent).toBe(
        'The disk is full.',
      );
      expect(noticed(el)).toBeUndefined();

      await press(dialog(), 'Archive instead');
      await press(el, 'Undo');
      expect(pane(el).querySelector('[role="alert"]')?.textContent).toBe(
        'The disk is full.',
      );
    });

    it('keeps the dialog open with the reason when it fails, and a second press deletes', async () => {
      knowledgeApi.readKnowledge.mockResolvedValue(shown);
      knowledgeApi.archiveAndDeleteKnowledge
        .mockRejectedValueOnce(
          refusedWith('INTERNAL', 'The disk is full.', 500),
        )
        .mockResolvedValueOnce({ deleted: true });
      const el = await mount();
      await openRow(el);
      await chooseMore(el, 'Delete…');
      await press(dialog(), 'Delete');

      expect(dialog().querySelector('[role="alert"]')?.textContent).toBe(
        'The disk is full.',
      );
      expect(el.textContent).toContain('Release checklist');
      await press(dialog(), 'Delete');

      expect(document.querySelector('[role="dialog"]')).toBeNull();
      expect(noticed(el)).toBe('Deleted Release checklist');
    });

    it('refuses what changed behind the open dialog, shows it as it stands, and deletes that on the next press', async () => {
      const moved = {
        ...shown,
        title: 'Release steps',
        place: 'global',
        rev: 8,
      };
      knowledgeApi.readKnowledge.mockResolvedValue(shown);
      knowledgeApi.archiveAndDeleteKnowledge
        .mockRejectedValueOnce(refusedWith('KNOWLEDGE_STALE', 'raw words'))
        .mockResolvedValueOnce({ deleted: true });
      const el = await mount();
      await openRow(el);
      await chooseMore(el, 'Delete…');
      knowledgeApi.readKnowledge.mockResolvedValue(moved);
      await act(async () => {
        changed.forEach((listener) => listener({ documentId: 'd1' }));
      });
      await settle();
      expect(dialog().textContent).toContain('Release checklist');
      await press(dialog(), 'Delete');

      expect(knowledgeApi.archiveAndDeleteKnowledge).toHaveBeenLastCalledWith(
        sent(shown),
      );
      expect(dialog().querySelector('[role="alert"]')?.textContent).toBe(
        'This document changed after you opened it, so nothing was deleted. Look at it again, then try once more.',
      );
      expect(dialog().textContent).toContain('Delete “Release steps”?');
      await press(dialog(), 'Delete');

      expect(knowledgeApi.archiveAndDeleteKnowledge).toHaveBeenLastCalledWith(
        sent(moved),
      );
      expect(noticed(el)).toBe('Deleted Release steps');
    });
  });

  describe('a document another client deletes', () => {
    const GONE = refusedWith('KNOWLEDGE_NOT_FOUND', 'no document d1', 404);
    const deletedElsewhere = async (): Promise<void> => {
      knowledgeApi.readKnowledge.mockRejectedValue(GONE);
      await act(async () => {
        changed.forEach((listener) =>
          listener({ documentId: 'd1', change: 'deleted', place: 'global' }),
        );
      });
      await settle();
    };
    const said = (el: HTMLElement) =>
      el.querySelector('[role="status"]')?.textContent;

    it.each([
      ['desktop', 'its delete dialog up'],
      ['phone', 'its delete dialog up'],
      ['desktop', 'nothing over it'],
      ['phone', 'nothing over it'],
    ] as const)(
      'names it as already deleted on a %s with %s',
      async (width, over) => {
        stubWidth(width);
        const el = await mount();
        await openRow(el);
        if (over === 'its delete dialog up') {
          await chooseMore(el, 'Delete…');
          expect(dialog()).toBeDefined();
        }
        await deletedElsewhere();

        expect(document.querySelector('[role="dialog"]')).toBeNull();
        expect(el.querySelector('[data-slot="knowledge-doc-head"]')).toBeNull();
        expect(said(el)).toBe('Release checklist was already deleted.');
        expect(el.querySelector('[role="alert"]')).toBeNull();
      },
    );

    it.each(['desktop', 'phone'] as const)(
      'keeps the text of an open form on a %s, with nothing left to save, and says it again once the form closes',
      async (width) => {
        stubWidth(width);
        const el = await mount();
        await openRow(el);
        await press(pane(el), 'Edit');
        const body = () =>
          pane(el).querySelector<HTMLTextAreaElement>('textarea[id$="-body"]')!;
        await type(body(), 'My unsaved draft.');
        await deletedElsewhere();

        expect(body().value).toBe('My unsaved draft.');
        expect(button(pane(el), 'Save').disabled).toBe(true);
        expect(said(pane(el))).toBe('Already deleted · your text is kept');
        expect(
          pane(el).querySelector('[data-slot="knowledge-edit-head"]')
            ?.textContent,
        ).toContain('Release checklist');
        expect(() => button(pane(el), 'Reload')).toThrow();
        await press(pane(el), 'Cancel');

        expect(said(el)).toBe('Release checklist was already deleted.');
      },
    );

    it('says so too when its event was missed and an action finds it gone', async () => {
      const el = await mount();
      await openRow(el);
      knowledgeApi.readKnowledge.mockRejectedValue(GONE);
      knowledgeApi.archiveKnowledge.mockRejectedValue(GONE);
      await chooseMore(el, 'Archive');

      expect(said(el)).toBe('Release checklist was already deleted.');
      expect(el.textContent).not.toContain('no document d1');
    });

    it.each(['active', 'archived'] as const)(
      'never claims the delete of an %s document that was gone before the press',
      async (status) => {
        knowledgeApi.readKnowledge.mockResolvedValue(
          aKnowledgeDocument({ status }),
        );
        knowledgeApi.deleteKnowledge.mockResolvedValue({ deleted: false });
        knowledgeApi.archiveAndDeleteKnowledge.mockResolvedValue({
          deleted: false,
        });
        const el = await mount();
        await openRow(el);
        await chooseMore(el, 'Delete…');
        await press(dialog(), 'Delete');

        expect(said(el)).toBe('Release checklist was already deleted.');
      },
    );
  });

  it.each(['deleted', 'rejected'] as const)(
    'reads nothing of a document its own press %s, though the event comes before the answer',
    async (change) => {
      const landed = (answer: unknown) => async () => {
        changed.forEach((listener) =>
          listener({ documentId: 'd1', change, place: 'global' }),
        );
        return answer;
      };
      if (change === 'rejected') {
        proposeChange({ baseRev: 0 });
        knowledgeApi.rejectKnowledgeRevision.mockImplementation(
          landed({ deleted: true }),
        );
      }
      knowledgeApi.archiveAndDeleteKnowledge.mockImplementation(
        landed({ deleted: true }),
      );
      const el = await mount();
      await openRow(el);
      knowledgeApi.readKnowledge.mockClear();
      knowledgeApi.listKnowledgeRevisions.mockClear();
      if (change === 'rejected') {
        await press(pane(el), 'Reject');
        await press(dialog(), 'Reject');
      } else {
        await chooseMore(el, 'Delete…');
        await press(dialog(), 'Delete');
      }

      expect(knowledgeApi.readKnowledge).not.toHaveBeenCalled();
      expect(knowledgeApi.listKnowledgeRevisions).not.toHaveBeenCalled();
      expect(noticed(el)).toMatch(
        change === 'deleted' ? /^Deleted / : /^Rejected /,
      );
    },
  );

  it('says in words, never by its id, that a document it is asked for is gone', async () => {
    knowledgeApi.readKnowledge.mockRejectedValue(
      refusedWith('KNOWLEDGE_NOT_FOUND', 'no document d1', 404),
    );
    const el = await mount({ request: { documentId: 'd1' } });

    expect(el.querySelector('[role="alert"]')?.textContent).toBe(
      'This document no longer exists.',
    );
  });

  it('never opens again the document it just deleted, as a phone going back to its address asks', async () => {
    knowledgeApi.archiveAndDeleteKnowledge.mockResolvedValue({ deleted: true });
    const el = await mount();
    await openRow(el);
    await chooseMore(el, 'Delete…');
    await press(dialog(), 'Delete');
    knowledgeApi.readKnowledge
      .mockClear()
      .mockRejectedValue(
        refusedWith('KNOWLEDGE_NOT_FOUND', 'no document d1', 404),
      );
    await act(async () => {
      root!.render(knowledgePage({ request: { documentId: 'd1' } }));
    });
    await settle();

    expect(knowledgeApi.readKnowledge).not.toHaveBeenCalled();
    expect(el.querySelector('[role="alert"]')).toBeNull();
    expect(noticed(el)).toBe('Deleted Release checklist');
  });

  it('says over the list of a phone why a document did not open', async () => {
    stubWidth('phone');
    knowledgeApi.readKnowledge.mockRejectedValueOnce(
      refusedWith('INTERNAL', 'The disk is full.', 500),
    );
    const el = await mount();
    await openRow(el);

    expect(el.querySelector('[role="alert"]')?.textContent).toBe(
      'The disk is full.',
    );
    await openRow(el);
    expect(el.querySelector('[role="alert"]')).toBeNull();
  });

  it.each([
    ['Archive', 'archiveKnowledge'],
    ['Export as Markdown', 'exportKnowledge'],
  ] as const)(
    'says why %s failed above the text, where a scrolled document still shows it, and clears it once it works',
    async (label, call) => {
      knowledgeApi[call].mockRejectedValueOnce(
        refusedWith('INTERNAL', 'The disk is full.', 500),
      );
      const el = await mount();
      await openRow(el);
      await chooseMore(el, label);

      const alert = pane(el).querySelector('[role="alert"]');
      expect(alert?.textContent).toBe('The disk is full.');
      expect(alert?.closest('.overflow-y-auto')).toBeNull();
      if (label === 'Export as Markdown') {
        return;
      }
      await chooseMore(el, label);
      expect(pane(el).querySelector('[role="alert"]')).toBeNull();
    },
  );

  it('exports on the Mac through the main process', async () => {
    knowledgeApi.exportKnowledge.mockResolvedValue({
      markdown: '# x',
      name: 'x.md',
    });
    const save = vi.fn().mockResolvedValue(undefined);
    window.geniro = createPreloadStub({ saveKnowledgeExport: save });
    const el = await mount();
    await openRow(el);
    await act(async () => {
      button(pane(el), 'More').click();
    });
    await act(async () => {
      [
        ...document.querySelectorAll<HTMLElement>(
          '[role="menuitem"], [role="option"]',
        ),
      ]
        .find((item) => item.textContent === 'Export as Markdown')
        ?.click();
    });
    await settle();

    expect(save).toHaveBeenCalledWith({
      markdown: '# x',
      suggestedName: 'x.md',
    });
  });

  it('re-reads the open document when its write lands, but not while editing', async () => {
    const el = await mount();
    await openRow(el);
    knowledgeApi.readKnowledge.mockResolvedValue(
      aKnowledgeDocument({ title: 'Renamed elsewhere' }),
    );
    await act(async () => {
      changed.forEach((listener) => listener({ documentId: 'd1' }));
    });
    await settle();
    expect(pane(el).textContent).toContain('Renamed elsewhere');

    await press(pane(el), 'Edit');
    knowledgeApi.readKnowledge.mockClear();
    await act(async () => {
      changed.forEach((listener) => listener({ documentId: 'd1' }));
    });
    await settle();
    expect(knowledgeApi.readKnowledge).not.toHaveBeenCalled();
  });
});

describe('Knowledge — the ways in', () => {
  it('opens the document a request names', async () => {
    const el = await mount({ request: { documentId: 'd1' } });

    expect(
      pane(el).querySelector('[data-slot="knowledge-doc-head"]'),
    ).not.toBeNull();
    expect(knowledgeApi.readKnowledge).toHaveBeenCalledWith({ id: 'd1' });
  });

  it('says when nothing is filed under the handle a request names', async () => {
    knowledgeApi.listKnowledge.mockResolvedValue(page([]));
    const el = await mount({ request: { handle: 'gone-doc' } });

    expect(el.textContent).toContain('Nothing is filed as gone-doc any more.');
  });

  it('takes a request for a document with a waiting write to its review bar', async () => {
    proposeChange();
    const el = await mount({ request: { documentId: 'd1' } });

    expect(
      pane(el).querySelector('[data-slot="knowledge-review-bar"]'),
    ).not.toBeNull();
    expect(pane(el).textContent).toContain('Proposed change');
  });
});

describe('Knowledge — review on the document', () => {
  it('draws a new document raw, with its own bar and no tabs', async () => {
    knowledgeApi.readKnowledge.mockResolvedValue(
      aKnowledgeDocument({ status: 'proposed', rev: 0, pending: 1 }),
    );
    knowledgeApi.listKnowledgeRevisions.mockResolvedValue({
      revisions: [
        aKnowledgeRevision({ baseRev: 0, diff: '', body: '<!-- keep -->' }),
      ],
    });
    knowledgeApi.readKnowledgeRevision.mockResolvedValue(
      aKnowledgeRevision({ baseRev: 0, diff: '', body: '<!-- keep -->' }),
    );
    const el = await mount({ request: { documentId: 'd1' } });

    expect(
      pane(el).querySelector('[data-slot="knowledge-review-bar"]')?.textContent,
    ).toContain('claude proposes a new document');
    expect(
      pane(el).querySelector('[data-slot="knowledge-raw"]')?.textContent,
    ).toBe('<!-- keep -->');
    expect(pane(el).querySelector('[role="tab"]')).toBeNull();
  });

  it('asks before approving, then approves and shows the document with its notice', async () => {
    proposeChange();
    knowledgeApi.approveKnowledgeRevision.mockResolvedValue({
      handle: 'release-checklist',
      rev: 8,
    });
    const el = await mount({ request: { documentId: 'd1' } });
    await press(pane(el), 'Approve');

    expect(dialog().textContent).toContain(
      'The next read returns this text. A run already going keeps its index until it ends.',
    );
    expect(knowledgeApi.approveKnowledgeRevision).not.toHaveBeenCalled();
    knowledgeApi.readKnowledge.mockResolvedValue(
      aKnowledgeDocument({ rev: 8 }),
    );
    knowledgeApi.listKnowledgeRevisions.mockResolvedValue({ revisions: [] });
    await press(dialog(), 'Approve');

    expect(knowledgeApi.approveKnowledgeRevision).toHaveBeenCalledWith({
      revisionId: 'r1',
      approveKnowledgeRevisionDto: {},
    });
    expect(noticed(el)).toBe('Approved Release checklist');
    expect(
      pane(el).querySelector('[data-slot="knowledge-review-bar"]'),
    ).toBeNull();
  });

  it('asks again for a change proposed before the document moved, naming both places, and approves it for where it stands now', async () => {
    proposeChange({ movedFrom: 'global' });
    knowledgeApi.approveKnowledgeRevision.mockResolvedValue({
      handle: 'release-checklist',
      rev: 8,
    });
    const el = await mount({ request: { documentId: 'd1' } });
    const bar = pane(el).querySelector('[data-slot="knowledge-review-bar"]')!;

    expect(bar.textContent).toContain(
      'proposed this change before the document moved',
    );
    expect(bar.textContent).toContain(
      'Proposed in Global; approve it again for Atlas',
    );
    await press(pane(el), 'Approve for Atlas');
    expect(dialog().textContent).toContain(
      'It was proposed while the document was in Global. It is in Atlas now, so everyone who reads it there will read this text.',
    );
    knowledgeApi.readKnowledge.mockResolvedValue(
      aKnowledgeDocument({ rev: 8 }),
    );
    knowledgeApi.listKnowledgeRevisions.mockResolvedValue({ revisions: [] });
    await press(dialog(), 'Approve for Atlas');

    expect(knowledgeApi.approveKnowledgeRevision).toHaveBeenCalledWith({
      revisionId: 'r1',
      approveKnowledgeRevisionDto: { place: 'project:p1' },
    });
  });

  it('rejects after its confirm', async () => {
    proposeChange();
    knowledgeApi.rejectKnowledgeRevision.mockResolvedValue(undefined);
    const el = await mount({ request: { documentId: 'd1' } });
    await press(pane(el), 'Reject');
    knowledgeApi.listKnowledgeRevisions.mockResolvedValue({ revisions: [] });
    await press(dialog(), 'Reject');

    expect(knowledgeApi.rejectKnowledgeRevision).toHaveBeenCalledWith({
      revisionId: 'r1',
    });
    expect(noticed(el)).toBe('Rejected Release checklist');
  });

  it('offers a stale proposal its text and Reject, never Approve, on a neutral bar', async () => {
    proposeChange({ stale: true });
    const el = await mount({ request: { documentId: 'd1' } });
    const bar = pane(el).querySelector('[data-slot="knowledge-review-bar"]')!;

    expect(bar.textContent).toContain('This proposal is out of date');
    expect(bar.querySelector('[data-slot="attention-bar"]')).toBeNull();
    expect(button(bar, 'Copy proposed text')).toBeDefined();
    expect(button(bar, 'Reject')).toBeDefined();
    expect(() => button(pane(el), 'Approve')).toThrow();
  });

  it.each(['desktop', 'phone'] as const)(
    'offers Restore instead of Approve for a change to an archived document on a %s, and Approve once it is restored',
    async (width) => {
      stubWidth(width);
      proposeChange();
      knowledgeApi.readKnowledge.mockResolvedValue(
        aKnowledgeDocument({ status: 'archived', pending: 1 }),
      );
      const el = await mount({ request: { documentId: 'd1' } });
      const actions = (): Element =>
        pane(el).querySelector(
          width === 'phone'
            ? '[data-slot="knowledge-review-dock"]'
            : '[data-slot="knowledge-review-bar"]',
        )!;

      expect(pane(el).textContent).toContain(
        'Restore the document to approve it.',
      );
      expect(() => button(pane(el), 'Approve')).toThrow();
      expect(button(actions(), 'Reject')).toBeDefined();
      knowledgeApi.readKnowledge.mockResolvedValue(
        aKnowledgeDocument({ pending: 1 }),
      );
      await press(actions(), 'Restore');

      expect(knowledgeApi.restoreKnowledge).toHaveBeenCalledExactlyOnceWith({
        id: 'd1',
      });
      expect(button(actions(), 'Approve')).toBeDefined();
    },
  );

  it('keeps Edit and the menu with its delete on a phone while a change waits', async () => {
    stubWidth('phone');
    proposeChange();
    const el = await mount({ request: { documentId: 'd1' } });

    expect(button(pane(el), 'Edit')).toBeDefined();
    await chooseMore(el, 'Delete…');
    await press(dialog(), 'Delete');
    expect(knowledgeApi.archiveAndDeleteKnowledge).toHaveBeenCalledOnce();
  });

  it('turns a race lost on approve into the stale bar', async () => {
    proposeChange();
    knowledgeApi.approveKnowledgeRevision.mockRejectedValue(PROPOSAL_STALE);
    const el = await mount({ request: { documentId: 'd1' } });
    await press(pane(el), 'Approve');
    knowledgeApi.readKnowledgeRevision.mockResolvedValue(
      aKnowledgeRevision({ stale: true }),
    );
    await press(dialog(), 'Approve');

    expect(
      pane(el).querySelector('[data-slot="knowledge-review-bar"]')?.textContent,
    ).toContain('out of date');
    expect(() => button(pane(el), 'Approve')).toThrow();
  });

  it('draws the whole text, not a diff, for a never-reviewed document with a waiting change', async () => {
    proposeChange();
    knowledgeApi.readKnowledge.mockResolvedValue(
      aKnowledgeDocument({ pending: 1, approvedAt: null }),
    );
    const el = await mount({ request: { documentId: 'd1' } });

    expect(pane(el).textContent).toContain('approves its whole text');
    expect(pane(el).querySelector('[data-slot="unified-diff"]')).toBeNull();
    expect(
      pane(el).querySelector('[data-slot="knowledge-raw"]')?.textContent,
    ).toBe('Tag only after CI is green and the changelog is read.');
  });
});

describe('Knowledge — the History tab', () => {
  const twoVersions = (): void => {
    knowledgeApi.readKnowledge.mockResolvedValue(
      aKnowledgeDocument({ rev: 2 }),
    );
    knowledgeApi.listKnowledgeRevisions.mockResolvedValue({
      revisions: [applied(2), applied(1)],
    });
    knowledgeApi.readKnowledgeRevision.mockImplementation(
      async ({ revisionId }: { revisionId: string }) =>
        revisionId === 'rev-2'
          ? applied(2, {
              diff: '@@ -1,1 +1,2 @@\n keep\n+added line',
            })
          : applied(1, {
              diff: '@@ -0,0 +1,2 @@\n+one\n+two',
            }),
    );
  };

  it('offers an archived document’s older version only once the document is restored', async () => {
    twoVersions();
    knowledgeApi.readKnowledge.mockResolvedValue(
      aKnowledgeDocument({ rev: 2, status: 'archived' }),
    );
    const el = await mount();
    await openRow(el);
    await pressTab(pane(el), 'History');
    await act(async () => {
      [...pane(el).querySelectorAll<HTMLElement>('li button')][1]!.click();
    });
    await settle();
    expect(() => button(pane(el), 'Restore version 1')).toThrow();

    knowledgeApi.readKnowledge.mockResolvedValue(
      aKnowledgeDocument({ rev: 2 }),
    );
    await press(pane(el), 'Restore document');

    expect(knowledgeApi.restoreKnowledge).toHaveBeenCalledWith({ id: 'd1' });
    expect(button(pane(el), 'Restore version 1')).toBeDefined();
  });

  it('restores an older version after its confirm, saying nothing is lost', async () => {
    twoVersions();
    knowledgeApi.restoreKnowledgeRevision.mockResolvedValue(
      aKnowledgeDocument({ rev: 3 }),
    );
    const el = await mount();
    await openRow(el);
    await pressTab(pane(el), 'History');
    await act(async () => {
      [...pane(el).querySelectorAll<HTMLElement>('li button')][1]!.click();
    });
    await settle();
    const history = pane(el).querySelector('[data-slot="knowledge-history"]')!;
    expect(history.textContent).toContain(
      'Restoring makes a new version; nothing is lost.',
    );
    expect(history.textContent).not.toContain('This is the current text.');

    await press(history, 'Restore version 1');
    await press(dialog(), 'Restore version 1');

    expect(knowledgeApi.restoreKnowledgeRevision).toHaveBeenCalledWith({
      revisionId: 'rev-1',
      restoreKnowledgeRevisionDto: { rev: 2 },
    });
  });
});

describe('Knowledge — editing in the pane', () => {
  it('saves quoting the revision read, and shows the saved document', async () => {
    knowledgeApi.updateKnowledge.mockResolvedValue(
      aKnowledgeDocument({ rev: 8 }),
    );
    const el = await mount();
    await openRow(el);
    await press(pane(el), 'Edit');
    await type(
      pane(el).querySelector<HTMLInputElement>('input[id$="-title"]')!,
      'Release steps',
    );
    await press(pane(el), 'Save');

    expect(knowledgeApi.updateKnowledge).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'd1',
        updateKnowledgeDto: expect.objectContaining({
          rev: 7,
          title: 'Release steps',
        }),
      }),
    );
    expect(el.textContent).toContain('Saved as version 8');
    expect(
      pane(el).querySelector('[data-slot="knowledge-edit-head"]'),
    ).toBeNull();
  });

  it('keeps the typed text, says "Changed elsewhere · your text is kept" in the head and offers Reload on a 409', async () => {
    knowledgeApi.updateKnowledge.mockRejectedValue(STALE);
    const el = await mount();
    await openRow(el);
    await press(pane(el), 'Edit');
    const title = pane(el).querySelector<HTMLInputElement>(
      'input[id$="-title"]',
    )!;
    await type(title, 'My edit');
    await press(pane(el), 'Save');
    const head = pane(el).querySelector('[data-slot="knowledge-edit-head"]')!;

    expect(head.textContent).toContain('Changed elsewhere · your text is kept');
    expect(button(head, 'Save').hasAttribute('disabled')).toBe(true);
    expect(
      pane(el).querySelector<HTMLInputElement>('input[id$="-title"]')?.value,
    ).toBe('My edit');

    knowledgeApi.readKnowledge.mockResolvedValue(
      aKnowledgeDocument({ title: 'Fresh from disk', rev: 8 }),
    );
    await press(head, 'Reload');

    expect(
      pane(el).querySelector<HTMLInputElement>('input[id$="-title"]')?.value,
    ).toBe('Fresh from disk');
    expect(
      pane(el).querySelector('[data-slot="knowledge-edit-head"]')?.textContent,
    ).not.toContain('Changed elsewhere');
  });

  it('refuses an empty title under its field, with no write', async () => {
    const el = await mount();
    await openRow(el);
    await press(pane(el), 'Edit');
    await type(
      pane(el).querySelector<HTMLInputElement>('input[id$="-title"]')!,
      '',
    );
    await press(pane(el), 'Save');

    expect(pane(el).textContent).toContain('Give the document a title.');
    expect(
      pane(el)
        .querySelector('input[id$="-title"]')
        ?.getAttribute('aria-invalid'),
    ).toBe('true');
    expect(knowledgeApi.updateKnowledge).not.toHaveBeenCalled();
  });

  it('asks before another row replaces an edit that was typed', async () => {
    knowledgeApi.listKnowledge.mockResolvedValue(
      page([aKnowledgeHead(), aKnowledgeHead({ id: 'd2', title: 'Second' })]),
    );
    const el = await mount();
    await openRow(el);
    await press(pane(el), 'Edit');
    await type(
      pane(el).querySelector<HTMLInputElement>('input[id$="-title"]')!,
      'Typed',
    );
    knowledgeApi.readKnowledge.mockClear();
    await openRow(el, 1);

    expect(dialog().textContent).toContain(
      'Your edits to this document are lost.',
    );
    expect(knowledgeApi.readKnowledge).not.toHaveBeenCalled();
    await press(dialog(), 'Discard');
    expect(knowledgeApi.readKnowledge).toHaveBeenCalledWith({ id: 'd2' });
  });

  it('asks before a row replaces a new document after its first key', async () => {
    const el = await mount();
    await press(el, 'New document');
    await type(
      pane(el).querySelector<HTMLTextAreaElement>('textarea[id$="-body"]')!,
      'x',
    );
    knowledgeApi.readKnowledge.mockClear();
    await openRow(el);

    expect(dialog().textContent).toContain(
      'Your edits to this document are lost.',
    );
    expect(knowledgeApi.readKnowledge).not.toHaveBeenCalled();
    await press(dialog(), 'Cancel');
    expect(
      pane(el).querySelector<HTMLTextAreaElement>('textarea[id$="-body"]')
        ?.value,
    ).toBe('x');
  });
});

describe('Knowledge — a new document', () => {
  it('opens the same form, follows the title with the handle, and creates', async () => {
    knowledgeApi.createKnowledge.mockResolvedValue(
      aKnowledgeDocument({ id: 'new1', handle: 'my-guide' }),
    );
    const el = await mount({ place: 'project:p1' });
    await press(el, 'New document');
    const form = pane(el);

    await type(
      form.querySelector<HTMLInputElement>('input[id$="-title"]')!,
      'My Guide',
    );
    expect(
      form.querySelector<HTMLInputElement>('input[id$="-handle"]')?.value,
    ).toBe('my-guide');
    await type(
      form.querySelector<HTMLTextAreaElement>('textarea[id$="-when"]')!,
      'When writing guides.',
    );
    await act(async () => {
      form
        .querySelector<HTMLTextAreaElement>('textarea[id$="-body"]')!
        .dispatchEvent(new Event('focus'));
    });
    await type(
      form.querySelector<HTMLTextAreaElement>('textarea[id$="-body"]')!,
      '# Guide',
    );
    await press(form, 'Save');

    expect(knowledgeApi.createKnowledge).toHaveBeenCalledWith({
      createKnowledgeDto: {
        place: 'project:p1',
        title: 'My Guide',
        whenToRead: 'When writing guides.',
        body: '# Guide',
        handle: 'my-guide',
      },
    });
    expect(el.textContent).toContain('Created');
  });

  it('says a taken handle on the handle field', async () => {
    knowledgeApi.createKnowledge.mockRejectedValue(
      new Error(
        'daemon POST /v1/knowledge failed (409): {"code":"HANDLE_TAKEN","message":"taken"}',
      ),
    );
    const el = await mount();
    await press(el, 'New document');
    const form = pane(el);
    await type(
      form.querySelector<HTMLInputElement>('input[id$="-title"]')!,
      'T',
    );
    await type(
      form.querySelector<HTMLTextAreaElement>('textarea[id$="-when"]')!,
      'W',
    );
    await type(
      form.querySelector<HTMLTextAreaElement>('textarea[id$="-body"]')!,
      'B',
    );
    await press(form, 'Save');

    expect(form.textContent).toContain('This handle is taken in Atlas.');
  });
});

const movePreview = (over = {}) => ({
  document: aKnowledgeHead(),
  from: 'project:p1',
  to: 'global',
  handle: 'release-checklist',
  unchanged: false,
  conflict: null,
  gains: [{ places: [], except: ['project:p1'] }],
  loses: [],
  shadowedBy: [],
  hides: [],
  references: [],
  incomplete: [],
  earlierVersions: 0,
  consent: 'consent-1',
  ...over,
});

const formOf = (el: HTMLElement): HTMLFormElement =>
  pane(el).querySelector<HTMLFormElement>('[data-slot="knowledge-form"]')!;

async function submitByKey(el: HTMLElement): Promise<void> {
  await act(async () => {
    formOf(el).requestSubmit();
  });
  await settle();
}

const linesOf = (el: HTMLElement): (string | null)[] =>
  [
    ...pane(el).querySelector('[data-slot="knowledge-move-lines"]')!.children,
  ].map((line) => line.textContent);

const headSave = (el: HTMLElement): HTMLButtonElement =>
  button(pane(el), 'Save');

async function restForCheck(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => {
      setTimeout(resolve, 300);
    });
  });
  await settle();
}

async function pickPlace(el: HTMLElement, label: string): Promise<void> {
  await act(async () => {
    el.querySelector<HTMLButtonElement>(
      '[data-menu-trigger][aria-label="Place"]',
    )!.click();
  });
  const option = [
    ...document.querySelectorAll<HTMLElement>('[role="option"]'),
  ].find((candidate) => candidate.textContent?.includes(label));
  await act(async () => {
    option!.click();
  });
  await act(async () => {
    await new Promise((resolve) => {
      setTimeout(resolve, 300);
    });
  });
  await settle();
}

describe('Knowledge — moving a document from its form', () => {
  it('shows who gains it before the save, then moves the same document and writes no new revision', async () => {
    knowledgeApi.previewKnowledgeMove.mockResolvedValue(movePreview());
    knowledgeApi.moveKnowledge.mockResolvedValue(
      aKnowledgeHead({ place: 'global', projectId: null }),
    );
    const el = await mount();
    await openRow(el);
    await press(pane(el), 'Edit');
    await pickPlace(pane(el), 'Global');

    expect(knowledgeApi.previewKnowledgeMove).toHaveBeenCalledWith({
      id: 'd1',
      to: 'global',
      handle: 'release-checklist',
    });
    const preview = pane(el).querySelector(
      '[data-slot="knowledge-move-preview"]',
    );
    expect(preview?.textContent).toContain('Moves from Atlas to Global');
    expect(preview?.textContent).toContain(
      'Gains access: every chat, apart from those of Atlas',
    );
    expect(preview?.textContent).not.toContain('earlier');

    await press(pane(el), 'Save');

    expect(knowledgeApi.moveKnowledge).toHaveBeenCalledWith({
      id: 'd1',
      moveKnowledgeDto: { to: 'global', rev: 7, consent: 'consent-1' },
    });
    expect(knowledgeApi.updateKnowledge).not.toHaveBeenCalled();
    expect(el.textContent).toContain('Moved to Global');
  });

  it('sends a moved and rewritten document as one move carrying the text, never a second write', async () => {
    knowledgeApi.previewKnowledgeMove.mockResolvedValue(movePreview());
    knowledgeApi.moveKnowledge.mockResolvedValue(
      aKnowledgeHead({ place: 'global', projectId: null, rev: 8 }),
    );
    const el = await mount();
    await openRow(el);
    await press(pane(el), 'Edit');
    await type(
      pane(el).querySelector<HTMLInputElement>('input[id$="-title"]')!,
      'Release list',
    );
    await pickPlace(pane(el), 'Global');
    await press(pane(el), 'Save');

    expect(knowledgeApi.moveKnowledge).toHaveBeenCalledTimes(1);
    expect(knowledgeApi.moveKnowledge).toHaveBeenCalledWith({
      id: 'd1',
      moveKnowledgeDto: expect.objectContaining({
        to: 'global',
        rev: 7,
        consent: 'consent-1',
        title: 'Release list',
        whenToRead: expect.any(String),
        body: expect.any(String),
      }),
    });
    expect(knowledgeApi.updateKnowledge).not.toHaveBeenCalled();
    expect(el.textContent).toContain('Saved as version 8 in Global');
  });

  it('holds Save, by button and by key, until the check of the new place has answered', async () => {
    let answer: (value: unknown) => void = () => undefined;
    knowledgeApi.previewKnowledgeMove.mockImplementation(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    const el = await mount();
    await openRow(el);
    await press(pane(el), 'Edit');
    await pickPlace(pane(el), 'Global');

    expect(pane(el).textContent).toContain('Checking what this change does');
    expect(headSave(el).disabled).toBe(true);
    await submitByKey(el);
    expect(knowledgeApi.moveKnowledge).not.toHaveBeenCalled();
    expect(pane(el).textContent).toContain(
      'Wait for the check of what this move changes.',
    );

    await act(async () => {
      answer(movePreview());
    });
    await settle();
    expect(headSave(el).disabled).toBe(false);
    await submitByKey(el);
    expect(knowledgeApi.moveKnowledge).toHaveBeenCalledWith({
      id: 'd1',
      moveKnowledgeDto: { to: 'global', rev: 7, consent: 'consent-1' },
    });
  });

  it('sends the consent of the place on screen, never a late answer for the place left', async () => {
    const answers = new Map<string, (value: unknown) => void>();
    knowledgeApi.previewKnowledgeMove.mockImplementation(
      ({ to }: { to: string }) =>
        new Promise((resolve) => {
          answers.set(to, resolve);
        }),
    );
    knowledgeApi.moveKnowledge.mockResolvedValue(
      aKnowledgeHead({ place: 'global', projectId: null }),
    );
    const el = await mount();
    await openRow(el);
    await press(pane(el), 'Edit');
    await pickPlace(pane(el), 'Global');
    const toGlobal = answers.get('global')!;
    await pickPlace(pane(el), 'Delivery');
    const toTeam = [...answers.keys()].find((key) => key !== 'global')!;

    await act(async () => {
      toGlobal(movePreview({ consent: 'consent-global' }));
    });
    await settle();
    expect(headSave(el).disabled).toBe(true);
    await submitByKey(el);
    expect(knowledgeApi.moveKnowledge).not.toHaveBeenCalled();

    await act(async () => {
      answers.get(toTeam)!(
        movePreview({ to: toTeam, consent: 'consent-team' }),
      );
    });
    await settle();
    await submitByKey(el);
    expect(knowledgeApi.moveKnowledge).toHaveBeenCalledWith({
      id: 'd1',
      moveKnowledgeDto: { to: toTeam, rev: 7, consent: 'consent-team' },
    });
  });

  it('keeps Save held after a failed check, and Check again asks once more', async () => {
    knowledgeApi.previewKnowledgeMove
      .mockRejectedValueOnce(new Error('daemon GET failed (500): {}'))
      .mockResolvedValue(movePreview());
    const el = await mount();
    await openRow(el);
    await press(pane(el), 'Edit');
    await pickPlace(pane(el), 'Global');

    expect(headSave(el).disabled).toBe(true);
    await press(pane(el), 'Check again');
    await restForCheck();
    expect(knowledgeApi.previewKnowledgeMove).toHaveBeenCalledTimes(2);
    expect(headSave(el).disabled).toBe(false);
  });

  it('checks and answers in one box of a fixed height, so the text field below never moves by itself', async () => {
    const LINES =
      'flex h-[40px] flex-col flex-wrap content-start overflow-hidden *:w-full max-sm:h-[80px]';
    const box = (el: HTMLElement) => {
      const lines = pane(el).querySelector<HTMLElement>(
        '[data-slot="knowledge-move-lines"]',
      )!;
      return {
        slot: lines.parentElement!.dataset.slot,
        look: lines.parentElement!.className,
        head: lines.previousElementSibling!.className,
        lines: lines.className,
      };
    };
    let settleCheck: (over: object | Error) => void = () => undefined;
    knowledgeApi.previewKnowledgeMove.mockImplementation(
      () =>
        new Promise((resolve, reject) => {
          settleCheck = (over) =>
            over instanceof Error ? reject(over) : resolve(movePreview(over));
        }),
    );
    const el = await mount();
    await openRow(el);
    await press(pane(el), 'Edit');
    await pickPlace(pane(el), 'Global');

    const checking = box(el);
    expect(checking).toMatchObject({
      slot: 'knowledge-move-checking',
      lines: LINES,
      head: expect.stringContaining('h-[20px]'),
    });

    const answers: [object | Error, string][] = [
      [new Error('daemon GET failed (500): {}'), 'knowledge-move-failed'],
      [
        {
          earlierVersions: 3,
          references: Array.from({ length: 9 }, (_, index) => ({
            kind: 'document',
            label: `Guide ${index}`,
            id: `d${index}`,
            readers: [],
            effect: 'loses',
            reach: 'all',
          })),
        },
        'knowledge-move-preview',
      ],
      [
        { conflict: { handle: 'release-checklist', suggested: 'r-2' } },
        'knowledge-move-preview',
      ],
      [{ unchanged: true }, 'knowledge-move-preview'],
    ];
    for (const [answer, slot] of answers) {
      await act(async () => settleCheck(answer));
      await settle();
      expect(box(el)).toEqual({ ...checking, slot });
      const handle = pane(el).querySelector<HTMLInputElement>(
        'input[id$="-handle"]',
      )!;
      await type(handle, `${handle.value}x`);
      await restForCheck();
      expect(box(el)).toEqual(checking);
    }
  });

  describe('a project deleted while a document is moving to it', () => {
    const NO_PROJECT = new Error(
      'daemon GET /v1/knowledge/d1/move-preview failed (400): {"code":"NO_PROJECT","message":"no project p2"}',
    );
    const placeField = (el: HTMLElement): HTMLButtonElement =>
      formOf(el).querySelector<HTMLButtonElement>(
        '[data-menu-trigger][aria-label="Place"]',
      )!;
    const placeError = (el: HTMLElement): string | null | undefined =>
      document.getElementById(placeField(el).getAttribute('aria-describedby')!)
        ?.textContent;
    const handleField = (el: HTMLElement): HTMLInputElement =>
      formOf(el).querySelector<HTMLInputElement>('input[id$="-handle"]')!;

    async function moveToBorealis(): Promise<HTMLDivElement> {
      projectsApi.listProjects.mockResolvedValue([
        aProject({ id: 'p1', name: 'Atlas' }),
        aProject({ id: 'p2', name: 'Borealis' }),
      ]);
      knowledgeApi.previewKnowledgeMove.mockResolvedValueOnce(
        movePreview({ to: 'project:p2' }),
      );
      const el = await mount();
      await openRow(el);
      await press(pane(el), 'Edit');
      await pickPlace(formOf(el), 'Borealis');
      expect(headSave(el).disabled).toBe(false);
      knowledgeApi.previewKnowledgeMove.mockRejectedValue(NO_PROJECT);
      return el;
    }

    it('keeps its name in the Place field and the head, never its id, and checks again by itself', async () => {
      const el = await moveToBorealis();

      projectsApi.listProjects.mockResolvedValue([
        aProject({ id: 'p1', name: 'Atlas' }),
      ]);
      await act(async () => {
        projectsChanged.forEach((listener) => listener({ textsOnly: false }));
      });
      await settle();
      expect(pane(el).textContent).not.toContain('p2');
      await restForCheck();

      expect(placeField(el).textContent).toBe('Borealis (deleted)');
      expect(
        pane(el).querySelector('[data-slot="knowledge-place"]')?.textContent,
      ).toBe('Borealis (deleted)');
      const marks = [
        ...pane(el).querySelectorAll('[data-slot="deleted-mark"]'),
      ];
      expect(marks.map((mark) => mark.className.includes('shrink-0'))).toEqual([
        true,
        true,
      ]);
      expect(marks.map((mark) => mark.previousSibling?.textContent)).toEqual([
        'Borealis',
        'Borealis',
      ]);
      expect(placeField(el).getAttribute('aria-invalid')).toBe('true');
      expect(placeError(el)).toBe('This place is gone: pick another.');
      expect(handleField(el).getAttribute('aria-invalid')).toBe('false');
      expect(headSave(el).disabled).toBe(true);
      expect(pane(el).textContent).not.toContain('p2');

      knowledgeApi.previewKnowledgeMove.mockResolvedValue(movePreview());
      await pickPlace(formOf(el), 'Global');
      expect(placeError(el)).toBe('');
      expect(placeField(el).getAttribute('aria-invalid')).toBe('false');
      expect(headSave(el).disabled).toBe(false);
    });

    it('puts a refused save on the Place field, not on the handle, and checks again', async () => {
      const el = await moveToBorealis();
      knowledgeApi.moveKnowledge.mockRejectedValue(NO_PROJECT);

      await press(pane(el), 'Save');
      expect(placeError(el)).toBe('This place is gone: pick another.');
      expect(handleField(el).getAttribute('aria-invalid')).toBe('false');
      await restForCheck();

      expect(knowledgeApi.previewKnowledgeMove).toHaveBeenCalledTimes(2);
      expect(placeError(el)).toBe('This place is gone: pick another.');
      expect(pane(el).textContent).toContain(
        'The chosen place no longer exists.',
      );
      expect(pane(el).textContent).not.toContain('no project p2');
      await submitByKey(el);
      expect(handleField(el).getAttribute('aria-invalid')).toBe('false');
    });
  });

  it('checks again when the daemon says what the move changes is different now', async () => {
    knowledgeApi.previewKnowledgeMove.mockResolvedValue(movePreview());
    knowledgeApi.moveKnowledge.mockRejectedValue(
      new Error(
        'daemon POST /v1/knowledge/d1/move failed (409): {"code":"KNOWLEDGE_CHANGED","message":"changed"}',
      ),
    );
    const el = await mount();
    await openRow(el);
    await press(pane(el), 'Edit');
    await pickPlace(pane(el), 'Global');
    await press(pane(el), 'Save');

    expect(pane(el).textContent).toContain(
      'This changed meanwhile: look again, then save.',
    );
    await restForCheck();
    expect(knowledgeApi.previewKnowledgeMove).toHaveBeenCalledTimes(2);
    expect(knowledgeApi.updateKnowledge).not.toHaveBeenCalled();
  });

  it('says the new readers can read its earlier versions too when it moves with a history', async () => {
    knowledgeApi.previewKnowledgeMove.mockResolvedValue(
      movePreview({ earlierVersions: 2 }),
    );
    const el = await mount();
    await openRow(el);
    await press(pane(el), 'Edit');
    await pickPlace(pane(el), 'Global');

    expect(linesOf(el)).toEqual([
      'Gains access, 2 earlier versions included: every chat, apart from those of Atlas',
    ]);
    await press(pane(el), 'Show all 2');
    expect(
      document.querySelector('[data-slot="knowledge-move-history"]')
        ?.textContent,
    ).toBe(
      'Its history moves with it: they can read its 2 earlier versions too.',
    );
  });

  it('says who gains and who loses it in the box itself, each in at most half of it, and what else Show all holds', async () => {
    knowledgeApi.previewKnowledgeMove.mockResolvedValue(
      movePreview({
        earlierVersions: 1,
        gains: [
          { places: ['project:p1'], except: [] },
          { places: ['team:delivery'], except: [] },
        ],
        loses: [{ places: [], except: ['project:p1'] }],
        references: ['one', 'two'].map((id) => ({
          kind: 'document',
          label: `Guide ${id}`,
          id,
          readers: [],
          effect: 'loses',
          reach: 'all',
        })),
      }),
    );
    const el = await mount();
    await openRow(el);
    await press(pane(el), 'Edit');
    await pickPlace(pane(el), 'Global');

    expect(headSave(el).disabled).toBe(false);
    expect(linesOf(el).slice(0, 2)).toEqual([
      'Gains access, 1 earlier version included: chats of Atlas; chats of Delivery',
      'Loses access: every chat, apart from those of Atlas',
    ]);
    const held = [
      ...pane(el).querySelectorAll('[data-slot="knowledge-move-held"]'),
    ];
    expect(held).toHaveLength(2);
    for (const line of held) {
      expect(line.className).toContain('line-clamp-1 max-sm:line-clamp-2');
    }

    await press(pane(el), 'Show all 6, with 2 references');
    const whole = document.querySelector('[data-slot="knowledge-move-whole"]')!;
    expect(whole.textContent).toContain('Gains access: chats of Delivery');
    expect(whole.textContent).toContain('Document “Guide two” in Global');
  });

  it('says who loses it when nobody gains it', async () => {
    knowledgeApi.previewKnowledgeMove.mockResolvedValue(
      movePreview({
        gains: [],
        loses: [{ places: [], except: ['project:p1'] }],
        earlierVersions: 2,
      }),
    );
    const el = await mount();
    await openRow(el);
    await press(pane(el), 'Edit');
    await pickPlace(pane(el), 'Global');

    expect(linesOf(el)).toEqual([
      'Loses access: every chat, apart from those of Atlas',
    ]);
  });

  it('says the text a save replaces becomes readable to the new readers, from the first key and only while it differs', async () => {
    knowledgeApi.previewKnowledgeMove.mockResolvedValue(movePreview());
    const el = await mount();
    await openRow(el);
    await press(pane(el), 'Edit');
    await pickPlace(pane(el), 'Global');
    const gains = () => linesOf(el)[0];
    const title = pane(el).querySelector<HTMLInputElement>(
      'input[id$="-title"]',
    )!;
    const stored = title.value;
    const plain = 'Gains access: every chat, apart from those of Atlas';
    expect(gains()).toBe(plain);

    await type(title, 'Release list');
    expect(gains()).toBe(
      'Gains access, 1 earlier version included: every chat, apart from those of Atlas',
    );

    await type(title, stored);
    expect(gains()).toBe(plain);
  });

  it('claims no new reader of an archived document, only who reads it once restored', async () => {
    knowledgeApi.previewKnowledgeMove.mockResolvedValue(
      movePreview({
        document: aKnowledgeHead({ status: 'archived' }),
        gains: [{ places: [], except: [] }],
        earlierVersions: 2,
      }),
    );
    const el = await mount();
    await openRow(el);
    await press(pane(el), 'Edit');
    await pickPlace(pane(el), 'Global');

    const preview = pane(el).querySelector(
      '[data-slot="knowledge-move-preview"]',
    );
    expect(preview?.textContent).toContain(
      'Nobody reads it now: it is archived. Once restored it is read by every chat, its 2 earlier versions included.',
    );
    expect(preview?.textContent).not.toContain('Gains access');
    expect(preview?.textContent).not.toContain('they can read');
  });

  it('offers the free handle when the new place holds the same one, and moves under it', async () => {
    knowledgeApi.previewKnowledgeMove.mockImplementation(
      async ({ handle }: { handle: string }) =>
        movePreview(
          handle === 'release-checklist'
            ? {
                conflict: {
                  handle: 'release-checklist',
                  suggested: 'release-checklist-2',
                },
              }
            : { handle },
        ),
    );
    knowledgeApi.moveKnowledge.mockResolvedValue(
      aKnowledgeHead({ place: 'global', handle: 'release-checklist-2' }),
    );
    const el = await mount();
    await openRow(el);
    await press(pane(el), 'Edit');
    await pickPlace(pane(el), 'Global');

    expect(
      pane(el).querySelector('[data-slot="knowledge-move-conflict"]')
        ?.textContent,
    ).toContain(
      'release-checklist is taken in Global; nothing there is overwritten.',
    );
    await press(pane(el), 'Use release-checklist-2');
    await act(async () => {
      await new Promise((resolve) => {
        setTimeout(resolve, 300);
      });
    });
    expect(
      pane(el).querySelector<HTMLInputElement>('input[id$="-handle"]')?.value,
    ).toBe('release-checklist-2');
    expect(
      pane(el).querySelector('[data-slot="knowledge-move-conflict"]'),
    ).toBeNull();

    await press(pane(el), 'Save');
    expect(knowledgeApi.moveKnowledge).toHaveBeenCalledWith({
      id: 'd1',
      moveKnowledgeDto: {
        to: 'global',
        rev: 7,
        consent: 'consent-1',
        handle: 'release-checklist-2',
      },
    });
  });

  it('keeps the form and names the place when the move is refused for a taken handle', async () => {
    knowledgeApi.previewKnowledgeMove.mockResolvedValue(movePreview());
    knowledgeApi.moveKnowledge.mockRejectedValue(
      new Error(
        'daemon POST /v1/knowledge/d1/move failed (409): {"code":"HANDLE_TAKEN","message":"taken"}',
      ),
    );
    const el = await mount();
    await openRow(el);
    await press(pane(el), 'Edit');
    await pickPlace(pane(el), 'Global');
    await press(pane(el), 'Save');

    expect(pane(el).textContent).toContain('This handle is taken in Global.');
    expect(knowledgeApi.updateKnowledge).not.toHaveBeenCalled();
  });

  it('saves a text edit in place with no move', async () => {
    knowledgeApi.updateKnowledge.mockResolvedValue(aKnowledgeHead({ rev: 8 }));
    const el = await mount();
    await openRow(el);
    await press(pane(el), 'Edit');
    await type(
      pane(el).querySelector<HTMLInputElement>('input[id$="-title"]')!,
      'Release list',
    );
    await press(pane(el), 'Save');

    expect(knowledgeApi.moveKnowledge).not.toHaveBeenCalled();
    expect(knowledgeApi.previewKnowledgeMove).not.toHaveBeenCalled();
    expect(el.textContent).toContain('Saved as version 8');
  });
});

describe('Knowledge — typing redraws the field, not the screen', () => {
  it('leaves the edit head alone while a new document is typed, and creates it with the typed text', async () => {
    knowledgeApi.createKnowledge.mockResolvedValue(
      aKnowledgeDocument({ id: 'new1', handle: 'my-guide' }),
    );
    const el = await mount({ place: 'project:p1' });
    await press(el, 'New document');
    const title = pane(el).querySelector<HTMLInputElement>(
      'input[id$="-title"]',
    )!;
    const before = renders.editHead;

    for (const value of ['M', 'My', 'My G', 'My Gu']) {
      await type(title, value);
    }

    expect(renders.editHead).toBe(before);
    await type(
      pane(el).querySelector<HTMLTextAreaElement>('textarea[id$="-when"]')!,
      'When writing guides.',
    );
    await type(
      pane(el).querySelector<HTMLTextAreaElement>('textarea[id$="-body"]')!,
      '# Guide',
    );
    await press(pane(el), 'Save');
    expect(knowledgeApi.createKnowledge).toHaveBeenCalledWith({
      createKnowledgeDto: expect.objectContaining({
        title: 'My Gu',
        whenToRead: 'When writing guides.',
        body: '# Guide',
        handle: 'my-gu',
      }),
    });
  });
});

describe('Knowledge — narrower windows', () => {
  it('makes the list and the document two screens on a phone, with Back to the list', async () => {
    stubWidth('phone');
    const el = await mount();
    expect(el.querySelector('[data-slot="knowledge-pane"]')).toBeNull();
    expect(el.querySelector('header')).not.toBeNull();
    await openRow(el);

    expect(el.querySelector('[data-slot="knowledge-list"]')).toBeNull();
    expect(el.querySelector('header')).toBeNull();
    await press(pane(el), 'Back');
    await settle();
    await act(async () => {
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(el.querySelector('[data-slot="knowledge-list"]')).not.toBeNull();
  });

  it('docks Reject and Approve at the bottom on a phone', async () => {
    stubWidth('phone');
    proposeChange();
    const el = await mount({ request: { documentId: 'd1' } });
    const dock = el.querySelector('[data-slot="knowledge-review-dock"]')!;

    expect(button(dock, 'Reject')).toBeDefined();
    expect(button(dock, 'Approve')).toBeDefined();
    expect(
      pane(el)
        .querySelector('[data-slot="knowledge-review-bar"]')
        ?.querySelector('button'),
    ).toBeNull();
  });

  it('gives the phone list a back button that leaves the page', async () => {
    stubWidth('phone');
    const onBack = vi.fn();
    const el = await mount({ onBack });

    await press(el, 'Back');
    await settle();
    await act(async () => {
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    await settle();
    expect(onBack).toHaveBeenCalled();
  });
});
