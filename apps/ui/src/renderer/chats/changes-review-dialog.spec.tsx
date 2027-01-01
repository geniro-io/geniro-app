// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type {
  ChangeText,
  ChangeTextRequest,
  CommitEntry,
  CommitList,
  FileLines,
  GitChange,
  PullRequestChanges,
  PullRequestCommits,
  PullRequestInfo,
  PullRequestRef,
  ReadFileLinesRequest,
} from '../../shared/contracts';
import { hashText } from '../../shared/hash-text';
import { pullRequestKey } from '../../shared/pull-request-ref';
import { createPreloadStub } from '../__fixtures__/preload-stub';
import { afterPopstate } from '../__tests__/after-popstate';
import { mountRoots } from '../__tests__/mount-into-document';
import { createLiveValue } from '../components/live-value';
import { overlaysTypedWords } from '../components/overlay-closers';
import type * as buttonModule from '../components/ui/button';
import { ChangesReviewDialog } from './changes-review-dialog';
import { reviewSendOf } from './review-sends';
import { fitName, splitName } from './review-tree-row';
import { useViewedFiles, viewedKeyOf } from './review-viewed';
import {
  readThreadFlag,
  reviewFoldsOf,
  ThreadUiMemoryContext,
  writeThreadFlag,
} from './thread-ui-memory';
import {
  type ChangesPlan,
  changesPlanOf,
  changesReadingOf,
  type PullRequestRoot,
  pullRequestRootKey,
} from './use-changes-source';
import type { ReviewComment, ReviewController } from './use-review-comments';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const renderCounts = vi.hoisted(() => ({ buttons: 0 }));

vi.mock('../components/ui/button', async (importOriginal) => {
  const actual = await importOriginal<typeof buttonModule>();
  return {
    ...actual,
    Button: (props: Parameters<typeof actual.Button>[0]) => {
      renderCounts.buttons += 1;
      return actual.Button(props);
    },
  };
});

type DialogProps = Parameters<typeof ChangesReviewDialog>[0];

const openRoot = mountRoots();

interface HeldFolder {
  folder: string;
  changes: GitChange[];
  upstreamBase: DialogProps['upstreamBase'];
  baseSha: string | null;
}

type ScreenInput = Omit<DialogProps, 'plan'> & {
  baseSha?: string | null;
  changes?: GitChange[];
  elsewhere?: HeldFolder[];
  host?: {
    pullRequests: { ref: PullRequestRef; title: string | null }[];
    omitted: number;
  };
  plan?: ChangesPlan;
};

function infoTitled(ref: PullRequestRef, title: string): PullRequestInfo {
  return {
    number: ref.number,
    title,
    state: 'merged',
    isDraft: false,
    headRefName: `feat/${ref.number}`,
    isCrossRepository: false,
    headRepositoryOwner: ref.owner,
    author: 'someone',
    url: ref.url,
    updatedAt: '2026-11-24T10:00:00.000Z',
    added: null,
    removed: null,
    changedFiles: 2,
  };
}

function propsOf({
  changes = [],
  elsewhere = [],
  host,
  plan,
  ...rest
}: ScreenInput): DialogProps {
  if (plan !== undefined) {
    return { ...rest, plan };
  }
  if (host !== undefined) {
    return {
      ...rest,
      plan: {
        roots: host.pullRequests.map(({ ref, title }) => ({
          kind: 'pull-request',
          key: pullRequestRootKey(ref),
          result: {
            ref,
            pullRequest: title === null ? null : infoTitled(ref, title),
          },
          local: null,
        })),
        merged: [],
        pending: 0,
        omitted: host.omitted,
        hasPullRequests: true,
      },
    };
  }
  return {
    ...rest,
    plan: changesPlanOf({
      folders: [
        {
          folder: rest.folder,
          primary: true,
          changes,
          upstreamBase: rest.upstreamBase ?? null,
          baseSha: rest.baseSha,
          pullRequest: null,
        },
        ...elsewhere.map((held) => ({
          folder: held.folder,
          primary: false,
          changes: held.changes,
          upstreamBase: held.upstreamBase ?? null,
          baseSha: held.baseSha,
          pullRequest: null,
        })),
      ],
      pullRequests: [],
      byKey: new Map(),
    }),
  };
}

const FOLDER = '/work/shop';
const THREAD = 'run-1';
const START = 'a'.repeat(40);
const BASE = 'b'.repeat(40);

function change(over: Partial<GitChange> & Pick<GitChange, 'path'>): GitChange {
  return {
    status: 'modified',
    oldPath: null,
    diff: null,
    added: null,
    removed: null,
    ...over,
  };
}

const TS_BODY = [
  'diff --git a/src/a.ts b/src/a.ts',
  'index 1111111..2222222 100644',
  '--- a/src/a.ts',
  '+++ b/src/a.ts',
  '@@ -20,3 +20,4 @@ export function total(items: Item[]) {',
  ' const a = 1;',
  '-const b = 2;',
  '+const b = 3;',
  '+const extra = 4;',
  ' const c = 5;',
].join('\n');

const FILE_A = change({
  path: 'src/a.ts',
  diff: TS_BODY,
  added: 2,
  removed: 1,
});

const FILE_A_EDITED = change({
  path: 'src/a.ts',
  diff: TS_BODY.replace('const extra = 4;', 'const extra = 40;'),
  added: 2,
  removed: 1,
});

const FILE_B = change({
  path: 'src/b.ts',
  diff: [
    'diff --git a/src/b.ts b/src/b.ts',
    'index 3333333..4444444 100644',
    '--- a/src/b.ts',
    '+++ b/src/b.ts',
    '@@ -1,2 +1,2 @@',
    '-export const limit = 10;',
    '+export const limit = 20;',
    ' export const other = 1;',
  ].join('\n'),
  added: 1,
  removed: 1,
});

const FILE_BINARY = change({
  path: 'img/logo.png',
  diff: [
    'diff --git a/img/logo.png b/img/logo.png',
    'index 5555555..6666666 100644',
    'Binary files a/img/logo.png and b/img/logo.png differ',
  ].join('\n'),
});

function comment(over: Partial<ReviewComment> = {}): ReviewComment {
  return {
    id: 'c1',
    number: 1,
    folder: FOLDER,
    path: 'src/a.ts',
    pullRequest: null,
    side: 'new',
    startLine: 21,
    endLine: 21,
    quote: 'const b = 3;',
    context: null,
    body: 'Extract this into a function.',
    status: 'draft',
    sentSeq: null,
    sentAt: null,
    agentStatus: null,
    agentReply: null,
    agentRepliedAt: null,
    agentMemberId: null,
    createdAt: '2026-11-24T10:00:00.000Z',
    updatedAt: '2026-11-24T10:00:00.000Z',
    ...over,
  };
}

function sent(over: Partial<ReviewComment> = {}): ReviewComment {
  return comment({
    status: 'sent',
    sentSeq: 7,
    sentAt: '2026-11-24T10:01:00.000Z',
    ...over,
  });
}

function review(over: Partial<ReviewController> = {}): ReviewController {
  return {
    comments: [],
    error: null,
    readError: null,
    retryRead: vi.fn(),
    add: vi.fn(async () => undefined),
    edit: vi.fn(async () => undefined),
    remove: vi.fn(async () => undefined),
    setStatus: vi.fn(async () => undefined),
    send: vi.fn(async () => undefined),
    sending: 'idle',
    note: createLiveValue(''),
    cancelWaiting: vi.fn(),
    keepContexts: vi.fn(async () => undefined),
    ...over,
  };
}

function screen(over: Partial<ScreenInput> = {}): ScreenInput {
  return {
    open: true,
    folder: FOLDER,
    startSha: START,
    baseSha: BASE,
    threadId: THREAD,
    changes: [FILE_A, FILE_B],
    truncated: false,
    unreadFolders: [],
    unavailableReason: null,
    error: null,
    loading: false,
    upstreamBase: null,
    review: review(),
    onRefresh: () => undefined,
    onClose: () => undefined,
    ...over,
  };
}

let container: HTMLDivElement | null = null;
let root: Root | null = null;
const originalMatchMedia = window.matchMedia;

async function update(props: ScreenInput): Promise<void> {
  await act(async () => {
    root!.render(
      <ThreadUiMemoryContext.Provider value={THREAD}>
        <ChangesReviewDialog {...propsOf(props)} />
      </ThreadUiMemoryContext.Provider>,
    );
  });
}

async function mount(props: ScreenInput): Promise<void> {
  ({ root, container } = openRoot());
  await update(props);
}

async function unmount(): Promise<void> {
  await act(async () => {
    root?.unmount();
  });
  container?.remove();
  root = null;
  container = null;
}

function stubViewport(narrow: boolean): void {
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: narrow,
    media: query,
    onchange: null,
    addListener: () => undefined,
    removeListener: () => undefined,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    dispatchEvent: () => false,
  }));
}

afterEach(async () => {
  await unmount();
  delete (Element.prototype as Partial<Element>).scrollIntoView;
  localStorage.clear();
  if (originalMatchMedia === undefined) {
    Reflect.deleteProperty(window, 'matchMedia');
  } else {
    window.matchMedia = originalMatchMedia;
  }
});

const listCommits =
  vi.fn<(dir: string, baseSha: string) => Promise<CommitList>>();
const getPullRequestCommits =
  vi.fn<(refs: readonly PullRequestRef[]) => Promise<PullRequestCommits[]>>();

/** What was brought into view, by its text. */
const shown: (string | null)[] = [];

beforeEach(() => {
  history.replaceState(null, '');
  shown.length = 0;
  Element.prototype.scrollIntoView = function (this: Element) {
    shown.push(this.textContent);
  };
  localStorage.clear();
  listCommits.mockReset();
  listCommits.mockResolvedValue({
    commits: [],
    truncated: false,
    unavailableReason: null,
  });
  getPullRequestCommits.mockReset();
  window.geniro = createPreloadStub({ listCommits, getPullRequestCommits });
});

function text(): string {
  return document.body.textContent ?? '';
}

function leaf(value: string): boolean {
  return [...document.querySelectorAll('*')].some(
    (el) => el.children.length === 0 && el.textContent?.trim() === value,
  );
}

function control(name: string): HTMLElement | null {
  return (
    [
      ...document.querySelectorAll<HTMLElement>(
        'button, textarea, input, select, [role="checkbox"]',
      ),
    ].find(
      (el) =>
        el.getAttribute('aria-label') === name ||
        (el.textContent ?? '').trim() === name,
    ) ?? null
  );
}

function must(name: string): HTMLElement {
  const found = control(name);
  if (found === null) {
    throw new Error('no control named "' + name + '"');
  }
  return found;
}

function sendHeader(): HTMLButtonElement {
  const found = [
    ...document.querySelectorAll<HTMLButtonElement>('button'),
  ].find((button) =>
    (button.textContent ?? '').trim().startsWith('Send review'),
  );
  if (found === undefined) {
    throw new Error('no Send review button');
  }
  return found;
}

function editor(): HTMLTextAreaElement {
  const field = document.querySelector<HTMLTextAreaElement>(
    'textarea[aria-label="Review comment"]',
  );
  if (field === null) {
    throw new Error('no review comment editor');
  }
  return field;
}

async function press(
  el: HTMLElement,
  init: MouseEventInit = {},
): Promise<void> {
  await act(async () => {
    el.dispatchEvent(new MouseEvent('click', { bubbles: true, ...init }));
  });
}

async function typeInto(
  field: HTMLTextAreaElement,
  value: string,
): Promise<void> {
  const setValue = Object.getOwnPropertyDescriptor(
    HTMLTextAreaElement.prototype,
    'value',
  )!.set!;
  await act(async () => {
    setValue.call(field, value);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

async function keyDown(el: Element, init: KeyboardEventInit): Promise<void> {
  await act(async () => {
    el.dispatchEvent(
      new KeyboardEvent('keydown', {
        bubbles: true,
        cancelable: true,
        ...init,
      }),
    );
  });
}

/** Picks a row of the ⋯ in the page's header. */
async function pick(label: string): Promise<void> {
  await press(must('More about these changes'));
  await press(
    [
      ...document.querySelectorAll<HTMLElement>(
        '[role="option"], [role="menuitem"]',
      ),
    ].find((option) => option.textContent?.trim() === label)!,
  );
}

/** Opens a file from the list a phone starts on. */
async function openOnPhone(name: string): Promise<void> {
  await press(
    [
      ...document.querySelectorAll<HTMLElement>(
        '[data-slot="review-file-row"]',
      ),
    ].find((row) => row.textContent?.includes(name))!,
  );
}

const tickedFiles = (): number =>
  document.querySelectorAll('nav [aria-label^="Viewed ·"]').length;

describe('ChangesReviewDialog — the screen', () => {
  it('says how many files and lines changed, and keeps the comparison behind ⋯', async () => {
    await mount(screen());

    expect(
      document.querySelector('[data-slot="review-figures"]')?.textContent,
    ).toBe('2 files · +3 −2');
    expect(text()).not.toContain('Working tree against');

    await pick('How this is compared');
    expect(text()).toContain('Working tree against ' + 'a'.repeat(12));

    await pick('How this is compared');
    expect(text()).not.toContain('Working tree against');
  });

  it('reads the changes again from ⋯', async () => {
    const onRefresh = vi.fn();
    await mount(screen({ onRefresh }));
    onRefresh.mockClear();

    await pick('Refresh');

    expect(onRefresh).toHaveBeenCalledTimes(1);
  });

  it('closes from its Back', async () => {
    const onClose = vi.fn();
    await mount(screen({ onClose }));

    await afterPopstate(() => void press(must('Back')), 'Back');

    expect(onClose).toHaveBeenCalled();
  });
});

describe('ChangesReviewDialog — thousands of files', () => {
  const COUNT = 3_000;
  const listed = (at: number): GitChange => ({
    path: `src/part-${at % 40}/file-${String(at).padStart(4, '0')}.ts`,
    status: 'modified',
    oldPath: null,
    added: 2,
    removed: 1,
    hash: `h${at}`,
    lines: 10,
  });
  const many = Array.from({ length: COUNT }, (_, at) => listed(at));
  const getChangeTexts = vi.fn(
    async ({ files }: ChangeTextRequest): Promise<ChangeText[]> =>
      files.map(({ path, status }) => ({
        path,
        status,
        diff: TS_BODY.replaceAll('src/a.ts', path),
      })),
  );
  let watched: Map<Element, IntersectionObserverCallback>;

  beforeEach(() => {
    watched = new Map();
    getChangeTexts.mockClear();
    window.geniro = createPreloadStub({ listCommits, getChangeTexts });
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(private readonly seen: IntersectionObserverCallback) {}
        observe(element: Element): void {
          watched.set(element, this.seen);
        }
        unobserve(element: Element): void {
          watched.delete(element);
        }
        disconnect(): void {
          watched.clear();
        }
      },
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  const cards = (): number =>
    document.querySelectorAll('[data-slot="review-file-card"]').length;
  const asked = (): number =>
    getChangeTexts.mock.calls.reduce(
      (sum, [{ files }]) => sum + files.length,
      0,
    );
  const comesNear = async (element: Element): Promise<void> => {
    await act(async () =>
      watched.get(element)!(
        [
          { isIntersecting: true, target: element },
        ] as unknown as IntersectionObserverEntry[],
        {} as IntersectionObserver,
      ),
    );
  };

  it('draws and reads only what is near the view, and keeps room for the rest', async () => {
    await mount(screen({ changes: many }));

    expect(document.querySelectorAll('[data-review-key]')).toHaveLength(COUNT);
    expect(cards()).toBeLessThan(10);
    expect(asked()).toBeLessThan(10);

    const last = [
      ...document.querySelectorAll<HTMLElement>('[data-review-key]'),
    ].at(-1)!;
    expect(last.style.height).not.toBe('');
    const drawn = cards();
    await comesNear(last);

    expect(cards()).toBe(drawn + 1);
    expect(last.style.height).toBe('');
  });

  it('reads what it remembers of the thread a few times, however many files there are', async () => {
    writeThreadFlag(THREAD, 'review-viewed:none', true);
    const getItem = vi.spyOn(Storage.prototype, 'getItem');
    try {
      await mount(screen({ changes: many }));

      expect(getItem.mock.calls.length).toBeLessThan(COUNT / 10);
    } finally {
      getItem.mockRestore();
    }
  });

  it('shows the lines of an open file once they are read, and asks again after a failure', async () => {
    getChangeTexts.mockRejectedValueOnce(new Error('git is busy'));
    await mount(screen({ changes: [listed(0)] }));
    expect(text()).toContain('git is busy');

    await press(must('Retry'));

    expect(text()).toContain('const extra = 4;');
    expect(getChangeTexts).toHaveBeenLastCalledWith({
      runId: THREAD,
      folder: FOLDER,
      files: [{ path: listed(0).path, status: 'modified', hash: 'h0' }],
    });
  });

  it('keeps the lines on screen while a changed file is read again', async () => {
    await mount(screen({ changes: [listed(0)] }));
    let answer: (texts: ChangeText[]) => void = () => undefined;
    getChangeTexts.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );

    await update(screen({ changes: [{ ...listed(0), hash: 'later' }] }));
    expect(text()).toContain('const extra = 4;');
    await act(async () =>
      answer([
        {
          path: listed(0).path,
          status: 'modified',
          diff: TS_BODY.replace('const extra = 4;', 'const extra = 40;'),
        },
      ]),
    );

    expect(text()).toContain('const extra = 40;');
  });

  const viewed = (): HTMLButtonElement =>
    document.querySelector<HTMLButtonElement>('[data-slot="review-viewed"]')!;
  const linePluses = (): number =>
    document.querySelectorAll('[data-slot="review-line-add"]').length;

  it.each([false, true])(
    'takes no line comment and no Viewed mark on an earlier version, and Retry brings the new one (phone: %s)',
    async (narrow) => {
      stubViewport(narrow);
      await mount(screen({ changes: [listed(0)] }));
      if (narrow) {
        await comesNear([...watched.keys()].at(-1)!);
        await press(
          document.querySelector<HTMLElement>('[data-slot="review-file-row"]')!,
        );
      }
      expect(linePluses()).toBeGreaterThan(0);
      expect(viewed().disabled).toBe(false);

      getChangeTexts.mockRejectedValueOnce(new Error('git is busy'));
      await update(screen({ changes: [{ ...listed(0), hash: 'later' }] }));

      expect(text()).toContain('const extra = 4;');
      expect(text()).toContain('this is an earlier version of it');
      expect(text()).toContain('git is busy');
      expect(linePluses()).toBe(0);
      expect(viewed().disabled).toBe(true);

      getChangeTexts.mockImplementationOnce(async ({ files }) =>
        files.map(({ path, status }) => ({
          path,
          status,
          diff: TS_BODY.replace('const extra = 4;', 'const extra = 40;'),
        })),
      );
      await press(must('Retry'));

      expect(text()).toContain('const extra = 40;');
      expect(text()).not.toContain('earlier version');
      expect(linePluses()).toBeGreaterThan(0);
      expect(viewed().disabled).toBe(false);
    },
  );

  it('keeps the phone press box of a line’s + inside its own line, short of the code', async () => {
    stubViewport(true);
    await mount(screen({ changes: [listed(0)] }));
    await comesNear([...watched.keys()].at(-1)!);
    await press(
      document.querySelector<HTMLElement>('[data-slot="review-file-row"]')!,
    );

    const pluses = [
      ...document.querySelectorAll('[data-slot="review-line-add"]'),
    ];
    expect(pluses.length).toBeGreaterThan(1);
    for (const plus of pluses) {
      expect(
        plus.className
          .split(/\s+/)
          .filter((name) => name.startsWith('max-sm:after:'))
          .toSorted(),
      ).toEqual([
        'max-sm:after:absolute',
        'max-sm:after:inset-y-0',
        'max-sm:after:right-0',
        'max-sm:after:w-touch',
      ]);
    }
  });

  it('lists the changes again by itself for a file that changed before it was read, and once only', async () => {
    getChangeTexts.mockImplementation(async ({ files }) =>
      files.map(({ path, status }) => ({ path, status, unread: 'changed' })),
    );
    try {
      const onRefresh = vi.fn(async () => undefined);
      await mount(screen({ changes: [listed(0)], onRefresh }));

      // Once as the screen opens, and once for the file.
      expect(onRefresh).toHaveBeenCalledTimes(2);
      expect(getChangeTexts).toHaveBeenCalledTimes(2);
      expect(text()).toContain('It changed while it was being read.');
    } finally {
      getChangeTexts.mockReset();
      getChangeTexts.mockImplementation(async ({ files }) =>
        files.map(({ path, status }) => ({ path, status, diff: TS_BODY })),
      );
    }
  });

  it('asks again for what did not fit one answer, two answers at a time', async () => {
    let live = 0;
    let peak = 0;
    getChangeTexts.mockImplementation(async ({ files }) => {
      live += 1;
      peak = Math.max(peak, live);
      await Promise.resolve();
      live -= 1;
      return files.map(({ path, status }, at) =>
        at === 0
          ? { path, status, diff: TS_BODY }
          : { path, status, unread: 'later' },
      );
    });
    const folders = ['/repo/one', '/repo/two', '/repo/three'];
    await mount(
      screen({
        changes: [listed(0), listed(1), listed(2)],
        elsewhere: folders.map((folder, at) => ({
          folder,
          changes: [listed(at + 3)],
          upstreamBase: null,
          baseSha: BASE,
        })),
      }),
    );
    await act(async () => undefined);

    expect(text()).not.toContain('Reading the file…');
    expect(peak).toBe(2);
  });

  it('says a comment could not be checked instead of sending it as current, and sends it once told to', async () => {
    const send = vi.fn(async () => undefined);
    const draft = comment({
      number: 1,
      path: listed(0).path,
      status: 'draft',
    });
    getChangeTexts.mockRejectedValue(new Error('git is busy'));
    await mount(
      screen({
        changes: [listed(0)],
        review: review({ comments: [draft], send }),
      }),
    );
    await press(must('Send review · 1'));
    const form = document.querySelector<HTMLElement>('#finish-review')!;
    const inForm = (label: string): HTMLElement =>
      [...form.querySelectorAll('button')].find(
        (button) => button.textContent === label,
      )!;
    await press(inForm('Send review'));

    expect(send).not.toHaveBeenCalled();
    expect(form.textContent).toContain('could not be checked');

    await press(inForm('Send anyway'));
    expect(send).toHaveBeenCalledExactlyOnceWith(null, {
      outdated: [],
      moved: [],
    });
  });

  it.each([
    { said: 'that folder', unreadFolders: ['/repo/worktree'] },
    { said: 'any folder', unreadFolders: null },
  ])(
    'does not call a draft outdated while $said was not read',
    async ({ unreadFolders }) => {
      const send = vi.fn(async () => undefined);
      const ctl = review({
        comments: [comment({ folder: '/repo/worktree' })],
        send,
      });
      await mount(screen({ review: ctl, unreadFolders }));

      expect(text()).toContain('its files were not read');
      expect(text()).not.toContain('No longer changed');

      await press(must('Send review · 1'));
      const inForm = (label: string): HTMLElement =>
        [
          ...document.querySelectorAll<HTMLElement>('#finish-review button'),
        ].find((button) => button.textContent === label)!;
      await press(inForm('Send review'));
      expect(send).not.toHaveBeenCalled();
      await press(inForm('Send anyway'));
      expect(send).toHaveBeenCalledExactlyOnceWith(null, {
        outdated: [],
        moved: [],
      });

      await update(screen({ review: ctl, unreadFolders: ['/repo/other'] }));
      expect(text()).toContain('No longer changed');
    },
  );

  describe('a draft on a file of the last whole list, already read, while the newest read failed', () => {
    const inForm = (label: string): HTMLElement =>
      [...document.querySelectorAll<HTMLElement>('#finish-review button')].find(
        (button) => button.textContent === label,
      )!;
    const given = async ({ files }: ChangeTextRequest): Promise<ChangeText[]> =>
      files.map(({ path, status }) => ({ path, status, diff: TS_BODY }));
    const read = async (): Promise<{
      send: ReturnType<typeof vi.fn>;
      shown: ScreenInput;
    }> => {
      getChangeTexts.mockImplementation(given);
      const send = vi.fn(async () => undefined);
      const shown = screen({
        changes: [listed(0)],
        review: review({
          comments: [comment({ path: listed(0).path, status: 'draft' })],
          send,
        }),
      });
      await mount(shown);
      expect(text()).toContain('const b = 3;');
      expect(text()).not.toContain('Its files were not read');
      return { send, shown };
    };

    it.each([
      { said: 'its folder', unreadFolders: [FOLDER] },
      { said: 'any folder', unreadFolders: null },
    ])(
      'is marked and asked about when git gave no answer about $said',
      async ({ unreadFolders }) => {
        const { send, shown } = await read();
        await update({ ...shown, unreadFolders, outOfDate: true });
        expect(text()).toContain('Its files were not read');

        await press(must('Send review · 1'));
        await press(inForm('Send review'));
        expect(send).not.toHaveBeenCalled();
        expect(text()).toContain('could not be checked');

        await update(shown);
        expect(text()).not.toContain('Its files were not read');
        await press(inForm('Check again'));
        expect(send).toHaveBeenCalledExactlyOnceWith(null, {
          outdated: [],
          moved: [],
        });
      },
    );

    it('is checked against git anew when only another folder failed', async () => {
      const { send, shown } = await read();
      await update({
        ...shown,
        unreadFolders: ['/repo/other'],
        outOfDate: true,
      });
      expect(text()).not.toContain('Its files were not read');

      getChangeTexts.mockImplementation(async ({ files }) =>
        files.map(({ path, status }) => ({ path, status, unread: 'changed' })),
      );
      await press(must('Send review · 1'));
      await press(inForm('Send review'));
      expect(send).not.toHaveBeenCalled();

      getChangeTexts.mockImplementation(given);
      await press(inForm('Check again'));
      expect(send).toHaveBeenCalledExactlyOnceWith(null, {
        outdated: [],
        moved: [],
      });
    });
  });

  it('keeps every Viewed mark of a long review, and the thread’s other folds, after folding everything', async () => {
    writeThreadFlag(THREAD, 'agents', true);
    const changes = many
      .slice(0, 1_600)
      .map((one, at) => ({ ...one, path: `src/folder-${at}/file.ts` }));
    const store = (): ReturnType<typeof useViewedFiles> => marks!;
    let marks: ReturnType<typeof useViewedFiles> | null = null;
    function Marks(): null {
      marks = useViewedFiles(THREAD);
      return null;
    }
    const { root } = openRoot();
    await act(async () => root.render(<Marks />));
    await act(async () => {
      for (const one of changes) {
        store().set(viewedKeyOf(`${FOLDER}\0${one.path}`), one.hash!);
      }
    });
    await mount(screen({ changes }));
    await pick('Collapse all');
    await pick('Expand all');
    await unmount();
    await mount(screen({ changes }));

    expect(control(`Mark as viewed ${changes[0]!.path}`)).toBeNull();
    expect(control(`Viewed ${changes[0]!.path}`)).not.toBeNull();
    expect(readThreadFlag(THREAD, 'agents')).toBe(true);
  });

  it('still knows a file marked by a version that kept the mark among the thread’s folds', async () => {
    const [one] = many;
    writeThreadFlag(THREAD, `review-viewed:${FOLDER}\0${one!.path}\0h0`, true);
    writeThreadFlag(THREAD, `review-viewed-any:${FOLDER}\0${one!.path}`, true);
    await mount(screen({ changes: [one!] }));
    expect(control(`Viewed ${one!.path}`)).not.toBeNull();

    await press(must(`Viewed ${one!.path}`));
    expect(control(`Mark as viewed ${one!.path}`)).not.toBeNull();
    expect(text()).not.toContain('Changed since you viewed it');
  });

  it('gives no figures while the thread has none yet, rather than its own count', async () => {
    await mount(screen({ changes: [listed(0)], reading: null }));

    expect(document.querySelector('[data-slot="review-figures"]')).toBeNull();
  });

  it('says beside Retry that the newest changes could not be read, and keeps the last ones', async () => {
    const onRefresh = vi.fn();
    await mount(
      screen({
        changes: [listed(0)],
        error: 'the Mac did not answer.',
        onRefresh,
      }),
    );
    onRefresh.mockClear();
    const line = document.querySelector<HTMLElement>(
      '[data-slot="failed-reads"]',
    )!;
    expect(line.textContent).toContain('Could not read the newest changes');
    expect(text()).toContain('file-0000.ts');

    await press(
      [...line.querySelectorAll('button')].find(
        ({ textContent }) => textContent === 'Retry',
      )!,
    );
    expect(onRefresh).toHaveBeenCalledOnce();
  });
});

describe('ChangesReviewDialog — the merged pull requests', () => {
  const refOf = (number: number): PullRequestRef => ({
    owner: 'acme',
    repo: 'web',
    number,
    url: `https://github.com/acme/web/pull/${number}`,
  });
  const over = (number: number): PullRequestRoot => ({
    kind: 'pull-request',
    key: pullRequestRootKey(refOf(number)),
    result: {
      ref: refOf(number),
      pullRequest: infoTitled(refOf(number), `Over ${number}`),
    },
    local: null,
  });
  const getPullRequestChanges = vi.fn(
    async (refs: readonly PullRequestRef[]): Promise<PullRequestChanges[]> =>
      refs.map((ref) => ({
        ref,
        changes: [change({ path: `src/over-${ref.number}.ts`, diff: TS_BODY })],
        truncated: false,
        unavailableReason: null,
      })),
  );
  const plan = (roots: ChangesPlan['roots']): ChangesPlan => ({
    roots,
    merged: [over(8), over(7)],
    pending: 0,
    omitted: 0,
    hasPullRequests: true,
  });
  const own = propsOf(screen({ changes: [FILE_A] })).plan.roots;

  beforeEach(() => {
    getPullRequestChanges.mockClear();
    window.geniro = createPreloadStub({ listCommits, getPullRequestChanges });
  });

  it.each([false, true])(
    'stay behind one line, unread and uncounted, until it is pressed (phone: %s)',
    async (narrow) => {
      stubViewport(narrow);
      await mount(screen({ plan: plan(own) }));
      const figures = (): string | null | undefined =>
        document.querySelector('[data-slot="review-figures"]')?.textContent;
      const before = figures();
      expect(before).toContain('1 file');
      expect(text()).not.toContain('Over 8');

      await press(must('Merged · 2'));

      expect(text()).toContain('Over 8');
      expect(text()).toContain('Over 7');
      expect(figures()).toBe(before);
      expect(getPullRequestChanges).not.toHaveBeenCalled();

      await press(
        document.querySelector<HTMLElement>(
          `[data-group="${over(8).key}"] [aria-expanded="false"]`,
        )!,
      );

      expect(getPullRequestChanges.mock.calls).toEqual([[[refOf(8)]]]);
      expect(text()).toContain('over-8.ts');

      await press(must('Merged · 2'));
      expect(text()).not.toContain('Over 8');
    },
  );

  it('are named when nothing else changed', async () => {
    await mount(screen({ plan: plan([]) }));

    expect(text()).toContain(
      'Nothing changed outside the merged pull requests.',
    );
    expect(control('Merged · 2')).not.toBeNull();
  });

  it('open by themselves for a comment made on one, and never call it gone while they are shut', async () => {
    const made = comment({
      number: 4,
      pullRequest: 'acme/web#8',
      path: 'src/over-8.ts',
    });
    const props = screen({
      plan: plan(own),
      review: review({ comments: [made] }),
    });
    await mount(props);
    expect(text()).not.toContain('No longer');

    await unmount();
    const reached = vi.spyOn(Element.prototype, 'scrollIntoView');
    try {
      await mount({ ...props, focusComment: 4 });
      await act(async () => undefined);

      expect(getPullRequestChanges.mock.calls).toEqual([[[refOf(8)]]]);
      const drawn = document.querySelector('[data-comment-number="4"]');
      expect(drawn).not.toBeNull();
      expect(reached.mock.contexts).toContain(drawn);
    } finally {
      reached.mockRestore();
    }
  });
});

describe('ChangesReviewDialog — pull requests read from their host', () => {
  const HOST = {
    pullRequests: [
      {
        ref: {
          owner: 'acme',
          repo: 'web',
          number: 2,
          url: 'https://github.com/acme/web/pull/2',
        },
        title: 'Newer',
      },
      {
        ref: {
          owner: 'group',
          repo: 'api',
          number: 9,
          url: 'https://gitlab.example.com/group/api/-/merge_requests/9',
          kind: 'gitlab' as const,
          host: 'gitlab.example.com',
          path: 'group/api',
        },
        title: 'Older',
      },
    ],
    omitted: 3,
  };

  const hostRead = vi.fn(async (refs: readonly PullRequestRef[]) =>
    refs.map((ref) =>
      ref.kind === 'gitlab'
        ? {
            ref,
            changes: [],
            truncated: false,
            unavailableReason: 'GitLab did not list the files.',
          }
        : {
            ref,
            changes: [
              change({
                path: 'img/pic.png',
                diff: null,
                added: 0,
                removed: 0,
              }),
              change({
                path: 'src/host.ts',
                diff: '@@ -20,1 +20,1 @@\n-const a = 1;\n+const a = 2;',
                added: 1,
                removed: 1,
              }),
            ],
            truncated: true,
            unavailableReason: null,
          },
    ),
  );

  const hostAnswer = hostRead.getMockImplementation()!;

  beforeEach(() => {
    hostRead.mockReset();
    hostRead.mockImplementation(hostAnswer);
    vi.stubGlobal('geniro', { getPullRequestChanges: hostRead, listCommits });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const hostScreen = (over: Partial<ScreenInput> = {}): ScreenInput =>
    screen({
      changes: [],
      unavailableReason: 'git could not read this folder’s changes.',
      host: HOST,
      ...over,
    });

  it('heads each pull request with its number and a link, lists its files, and says why they are read from the host', async () => {
    await mount(hostScreen());

    await pick('How this is compared');

    const dialog = document.body.textContent ?? '';
    expect(dialog).toContain('acme/web#2');
    expect(dialog).toContain('group/api!9');
    expect(dialog).toContain('GitLab did not list the files.');
    expect(
      [...document.querySelectorAll('[data-path]')].map((card) =>
        card.getAttribute('data-path'),
      ),
    ).toEqual(['img/pic.png', 'src/host.ts']);
    expect(dialog).toContain('GitHub sends no diff for this file');
    expect(dialog).toContain('More files changed than one read lists');
    expect(dialog).toContain(
      'They are read from GitHub. Comments stay in Geniro and go to this chat’s agent.',
    );
    expect(dialog).toContain('GitLab could not be read');
    expect(dialog).toContain('4+ files');
    expect(dialog).toContain('3 older ones are not shown.');
    expect(dialog).not.toContain('git could not read');
    expect(
      document.querySelector('a[href="https://github.com/acme/web/pull/2"]'),
    ).not.toBeNull();
    expect(hostRead.mock.calls).toEqual(
      HOST.pullRequests.map(({ ref }) => [[ref]]),
    );
  });

  it('says a pull request whose read failed could not be read, in its own frame', async () => {
    hostRead.mockImplementation(async (refs) => {
      if (refs[0]!.kind === 'gitlab') {
        throw new Error('glab crashed');
      }
      return [];
    });
    await mount(hostScreen());
    await act(async () => {
      await Promise.resolve();
    });

    const late = [
      ...document.querySelectorAll<HTMLElement>('[data-slot="review-group"]'),
    ].find((section) =>
      section.getAttribute('data-group')?.endsWith('group/api!9'),
    )!;
    expect(late.textContent).toContain('glab crashed');
    expect(document.body.textContent).not.toContain('Reading from');
  });

  it('takes comments on a host file under its pull request, reads no more lines, and keeps Viewed', async () => {
    const readFileLines = vi.fn(async () => ({
      lines: [],
      total: 99,
      unavailableReason: null,
    }));
    const ctl = review();
    await mount(hostScreen({ readFileLines, review: ctl }));
    await act(async () => {
      await Promise.resolve();
    });

    expect(
      document.querySelector('[aria-label="Comment on src/host.ts"]'),
    ).not.toBeNull();
    expect(readFileLines).not.toHaveBeenCalled();
    expect(document.body.textContent).not.toContain('more lines above');
    expect(document.body.textContent).toContain('Send review');

    await press(must('Comment on new line 20'));
    await typeInto(editor(), 'Why 2?');
    await press(must('Add to review'));
    expect(ctl.add).toHaveBeenCalledWith(
      expect.objectContaining({
        folder: 'pull-request:acme/web#2',
        path: 'src/host.ts',
        side: 'new',
        startLine: 20,
        quote: 'const a = 2;',
        body: 'Why 2?',
      }),
    );

    await press(must('Mark as viewed src/host.ts'));
    expect(tickedFiles()).toBe(1);
  });
});

describe('ChangesReviewDialog — what a file’s diff shows', () => {
  it('shows old and new line numbers and the hunk band of a modified file', async () => {
    await mount(screen({ changes: [FILE_A] }));

    expect(text()).toContain('@@ -20,3 +20,4 @@');
    expect(text()).toContain('export function total');
    expect(leaf('21')).toBe(true);
    expect(leaf('23')).toBe(true);
  });

  it('says a binary file is binary', async () => {
    await mount(screen({ changes: [FILE_BINARY] }));

    expect(text()).toMatch(/binary/i);
  });
});

describe('ChangesReviewDialog — Viewed', () => {
  it('folds a file once marked as viewed, and ticks it in the list', async () => {
    await mount(screen({ changes: [FILE_A, FILE_B] }));
    expect(tickedFiles()).toBe(0);

    await press(must('Mark as viewed src/a.ts'));

    expect(tickedFiles()).toBe(1);
    expect(text()).not.toContain('@@ -20,3 +20,4 @@');
    expect(text()).toContain('@@ -1,2 +1,2 @@');
  });

  it('unticks a file whose diff changed since it was viewed, and says so', async () => {
    await mount(screen({ changes: [FILE_A] }));
    await press(must('Mark as viewed src/a.ts'));

    await update(screen({ changes: [FILE_A_EDITED] }));

    expect(text()).toContain('Changed since you viewed it');
    expect(control('Mark as viewed src/a.ts')).not.toBeNull();
    expect(text()).toContain('@@ -20,3 +20,4 @@');
  });

  it('keeps the tick for the thread when the screen is closed and opened again', async () => {
    await mount(screen({ changes: [FILE_A, FILE_B] }));
    await press(must('Mark as viewed src/a.ts'));
    await unmount();

    await mount(screen({ changes: [FILE_A, FILE_B] }));

    expect(tickedFiles()).toBe(1);
  });
});

describe('ChangesReviewDialog — line comments', () => {
  it('adds a line comment with its line and that line’s text as the quote', async () => {
    const ctl = review();
    await mount(screen({ changes: [FILE_A], review: ctl }));

    await press(must('Comment on new line 21'));
    await typeInto(editor(), 'Extract this into a function.');
    await press(must('Add to review'));

    expect(ctl.add).toHaveBeenCalledWith({
      folder: FOLDER,
      path: 'src/a.ts',
      pullRequest: null,
      side: 'new',
      startLine: 21,
      endLine: 21,
      quote: 'const b = 3;',
      context: expect.objectContaining({ base: { from: 20, to: 22 } }),
      body: 'Extract this into a function.',
    });
  });

  it('refuses an empty comment', async () => {
    const ctl = review();
    await mount(screen({ changes: [FILE_A], review: ctl }));

    await press(must('Comment on new line 21'));
    await typeInto(editor(), '   ');
    await press(must('Add to review'));

    expect(ctl.add).not.toHaveBeenCalled();
  });

  it('covers a range from the first line number clicked to the one Shift-clicked', async () => {
    const ctl = review();
    await mount(screen({ changes: [FILE_A], review: ctl }));

    await press(must('Comment on new line 21'));
    await press(must('Comment on new line 22'), { shiftKey: true });
    await typeInto(editor(), 'Both lines');
    await press(must('Add to review'));

    expect(ctl.add).toHaveBeenCalledWith({
      folder: FOLDER,
      path: 'src/a.ts',
      pullRequest: null,
      side: 'new',
      startLine: 21,
      endLine: 22,
      quote: 'const b = 3;\nconst extra = 4;',
      context: expect.objectContaining({ base: { from: 20, to: 22 } }),
      body: 'Both lines',
    });
  });

  it('Edit, then Add to review, changes the body of a draft', async () => {
    const ctl = review({ comments: [comment()] });
    await mount(screen({ changes: [FILE_A], review: ctl }));

    await press(must('Edit'));
    await typeInto(editor(), 'Changed body');
    await press(must('Add to review'));

    expect(ctl.edit).toHaveBeenCalledWith('c1', 'Changed body');
  });
});

describe('ChangesReviewDialog — Send review', () => {
  it('shows the draft count and lists the drafts before sending, with an optional note', async () => {
    const ctl = review({
      comments: [
        comment({ id: 'c1', number: 1, body: 'First draft' }),
        comment({
          id: 'c2',
          number: 2,
          path: 'src/b.ts',
          startLine: 1,
          endLine: 1,
          quote: 'export const limit = 20;',
          body: 'Second draft',
        }),
      ],
    });
    await mount(screen({ changes: [FILE_A, FILE_B], review: ctl }));
    expect(text()).toContain('Send review · 2');

    await press(sendHeader());
    expect(text()).toContain('First draft');
    expect(text()).toContain('Second draft');
    await typeInto(
      document.querySelector<HTMLTextAreaElement>(
        'textarea[aria-label="Review note"]',
      )!,
      'Please check the sums',
    );
    await press(must('Send review'));

    expect(ctl.send).toHaveBeenCalledWith('Please check the sums', {
      outdated: [],
      moved: [],
    });
  });

  it('sends with null when no note is given', async () => {
    const ctl = review({ comments: [comment()] });
    await mount(screen({ changes: [FILE_A], review: ctl }));

    await press(sendHeader());
    await press(must('Send review'));

    expect(ctl.send).toHaveBeenCalledWith(null, { outdated: [], moved: [] });
  });

  it('keeps the note after Send review, for a review that does not go out', async () => {
    const ctl = review({ comments: [comment()] });
    await mount(screen({ changes: [FILE_A], review: ctl }));
    const noteField = (): HTMLTextAreaElement =>
      document.querySelector<HTMLTextAreaElement>(
        'textarea[aria-label="Review note"]',
      )!;
    await press(sendHeader());
    await typeInto(noteField(), 'A long note');
    await press(must('Send review'));

    await press(sendHeader());

    expect(noteField().value).toBe('A long note');
  });

  it('disables Send review when there are no drafts', async () => {
    await mount(
      screen({ changes: [FILE_A], review: review({ comments: [] }) }),
    );

    expect(sendHeader().disabled).toBe(true);
  });

  it('closes the panel on Escape and keeps the screen and its note', async () => {
    const onClose = vi.fn();
    const ctl = review({ comments: [comment()] });
    await mount(screen({ changes: [FILE_A], review: ctl, onClose }));
    await press(sendHeader());
    const note = document.querySelector<HTMLTextAreaElement>(
      'textarea[aria-label="Review note"]',
    )!;
    await typeInto(note, 'Half written');

    await keyDown(note, { key: 'Escape' });

    expect(document.querySelector('[data-slot="finish-review"]')).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    await press(sendHeader());
    expect(
      document.querySelector<HTMLTextAreaElement>(
        'textarea[aria-label="Review note"]',
      )!.value,
    ).toBe('Half written');
  });
});

describe('ChangesReviewDialog — the agent’s answers', () => {
  it('shows a sent comment with the agent’s reply and its status', async () => {
    const ctl = review({
      comments: [
        sent({
          agentStatus: 'fixed',
          agentReply: 'Moved the sum into its own function.',
          agentRepliedAt: '2026-11-24T10:05:00.000Z',
          agentMemberId: 'dev',
        }),
      ],
    });
    await mount(screen({ changes: [FILE_A], review: ctl }));

    expect(text()).toContain('Moved the sum into its own function.');
    expect(text()).toContain('Agent: fixed');
  });

  it('Resolve sends the comment to resolved, and a resolved comment folds to a line with Open', async () => {
    const ctl = review({
      comments: [sent({ agentStatus: 'fixed', agentReply: 'Done.' })],
    });
    await mount(screen({ changes: [FILE_A], review: ctl }));

    await press(must('Resolve'));
    expect(ctl.setStatus).toHaveBeenCalledWith('c1', 'resolved');

    await update(
      screen({
        changes: [FILE_A],
        review: review({
          comments: [
            sent({
              status: 'resolved',
              agentStatus: 'fixed',
              agentReply: 'Done.',
            }),
          ],
        }),
      }),
    );
    expect(text()).not.toContain('Extract this into a function.');
    expect(control('Open')).not.toBeNull();
  });
});

describe('ChangesReviewDialog — more lines', () => {
  it('Show more lines above reads them through readFileLines and inserts them with their numbers', async () => {
    const readFileLines = vi.fn(
      async (request: ReadFileLinesRequest): Promise<FileLines> => ({
        lines: Array.from(
          { length: request.to - request.from + 1 },
          (_, i) => 'const hidden' + (request.from + i) + ' = 0;',
        ),
        total: 40,
        unavailableReason: null,
      }),
    );
    await mount(screen({ changes: [FILE_A], readFileLines }));

    await press(must('Show 19 more lines above'));

    expect(readFileLines).toHaveBeenCalledWith(
      expect.objectContaining({
        dir: FOLDER,
        path: 'src/a.ts',
        from: 1,
        to: 19,
      }),
    );
    expect(text()).toContain('const hidden7 = 0;');
    expect(leaf('7')).toBe(true);
  });
});

describe('ChangesReviewDialog — small wrongs of a review', () => {
  const lines = (count: number): string[] =>
    Array.from({ length: count }, (_, at) => `disk${at + 1}`);
  const reader = (disk: readonly string[]) =>
    vi.fn(async ({ from, to }: ReadFileLinesRequest): Promise<FileLines> => ({
      lines: disk.slice(from - 1, to),
      total: disk.length,
      unavailableReason: null,
    }));
  const settle = async (): Promise<void> => {
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
  };

  it('stops a Shift-clicked range at the last line on screen before the lines it hides', async () => {
    const two = change({
      ...FILE_A,
      diff: `${TS_BODY}\n@@ -40,2 +41,2 @@\n-x\n+y\n z`,
    });
    const add = vi.fn<ReviewController['add']>(async () => undefined);
    await mount(screen({ changes: [two], review: review({ add }) }));

    await press(must('Comment on new line 21'));
    await press(must('Comment on new line 41'), { shiftKey: true });
    await typeInto(editor(), 'All of this');
    await press(must('Add to review'));

    expect(add).toHaveBeenCalledWith(
      expect.objectContaining({
        startLine: 21,
        endLine: 23,
        quote: 'const b = 3;\nconst extra = 4;\nconst c = 5;',
      }),
    );
  });

  it('names and quotes the lines of a comment that stands away from them', async () => {
    const lineless = change({
      ...FILE_A,
      diff: [
        ...TS_BODY.split('\n').slice(0, 4),
        '@@ -1,1 +1,500 @@',
        ...lines(500).map((line) => `+${line}`),
      ].join('\n'),
    });
    await mount(
      screen({
        changes: [lineless],
        review: review({
          comments: [sent({ startLine: 450, endLine: 450, quote: 'disk450' })],
        }),
      }),
    );

    const thread = document.querySelector('[data-comment-number="1"]');
    expect(thread?.textContent).toContain('Line 450');
    expect(thread?.textContent).toContain('disk450');
    expect(thread?.textContent).not.toContain('Outdated');
  });

  it('hides no line when "more lines below" is pressed twice at once', async () => {
    await mount(
      screen({ changes: [FILE_A], readFileLines: reader(lines(90)) }),
    );
    await settle();
    const button = must('Show 20 more lines below');
    await act(async () => {
      button.click();
      button.click();
    });
    await settle();
    await press(must('Show 20 more lines below'));
    await settle();

    expect(control('Comment on new line 44')).not.toBeNull();
    expect(control('Comment on new line 63')).not.toBeNull();
  });

  it('keeps a phone on the new file it reads when the agent commits it', async () => {
    stubViewport(true);
    const fresh = change({ ...FILE_B, status: 'untracked' });
    await mount(screen({ changes: [FILE_A, fresh] }));
    await openOnPhone('b.ts');

    await update(screen({ changes: [FILE_A, { ...fresh, status: 'added' }] }));

    expect(
      document.querySelector('[data-path]')?.getAttribute('data-path'),
    ).toBe('src/b.ts');
  });

  it('lists a path deleted from git and lying new on disk as two files', async () => {
    await mount(
      screen({
        changes: [
          change({ ...FILE_B, status: 'deleted' }),
          change({ ...FILE_B, status: 'untracked' }),
        ],
      }),
    );

    expect(document.querySelectorAll('[data-path="src/b.ts"]')).toHaveLength(2);
  });

  it('unticks a file with no diff to draw once it changed', async () => {
    const huge = change({ path: 'bundle.js', hash: '10:1' });
    await mount(screen({ changes: [huge] }));
    await press(must('Mark as viewed bundle.js'));
    expect(control('Viewed bundle.js')).not.toBeNull();

    await update(screen({ changes: [{ ...huge, hash: '12:2' }] }));

    expect(control('Mark as viewed bundle.js')).not.toBeNull();
    expect(text()).toContain('Changed since you viewed it');
  });

  it('sends the oldest fifty drafts of more, and says the rest wait', async () => {
    const send = vi.fn<ReviewController['send']>(async () => undefined);
    await mount(
      screen({
        changes: [FILE_A],
        review: review({
          send,
          comments: Array.from({ length: 52 }, (_, at) =>
            comment({
              id: `c${at + 1}`,
              number: at + 1,
              quote: 'gone',
              body: `Point ${at + 1}`,
            }),
          ),
        }),
      }),
    );

    expect(sendHeader().textContent).toBe('Send review · 50 of 52');
    await press(sendHeader());
    expect(
      document.querySelector('[data-slot="finish-review"]')?.textContent,
    ).toContain('the other 2 stay drafts');
    await press(must('Send review'));
    await settle();

    expect(send.mock.calls[0]?.[1]?.outdated).toHaveLength(50);
  });

  it('offers no change to a comment, and no send, in an archived thread', async () => {
    await mount(
      screen({
        archived: true,
        changes: [FILE_A],
        review: review({
          comments: [
            comment(),
            sent({ id: 'c2', number: 2, agentStatus: 'fixed' }),
            sent({ id: 'c3', number: 3, path: 'src/gone.ts' }),
          ],
        }),
      }),
    );

    expect(text()).toContain('Extract this into a function.');
    for (const name of ['Edit', 'Delete', 'Resolve', 'Not fixed']) {
      expect(control(name)).toBeNull();
    }
    expect(text()).not.toContain('Send review');
  });
});

describe('ChangesReviewDialog — a phone-width screen', () => {
  it('starts on the list and opens one file at a time, with Previous and Next', async () => {
    stubViewport(true);
    await mount(screen({ changes: [FILE_A, FILE_B] }));
    expect(text()).not.toContain('@@');

    await openOnPhone('a.ts');
    expect(text()).toContain('1 of 2');
    expect(text()).toContain('@@ -20,3 +20,4 @@');
    expect(text()).not.toContain('@@ -1,2 +1,2 @@');

    await press(must('Next file'));
    expect(text()).toContain('@@ -1,2 +1,2 @@');
    expect(text()).not.toContain('@@ -20,3 +20,4 @@');

    await press(must('Previous file'));
    expect(text()).toContain('@@ -20,3 +20,4 @@');
  });

  it('keeps Mark as viewed outside the scroll and stays on the file it marked', async () => {
    stubViewport(true);
    await mount(screen({ changes: [FILE_A, FILE_B] }));
    await openOnPhone('a.ts');

    const mark = must('Mark as viewed src/a.ts');
    expect(mark.closest('[data-slot="review-feed"]')).toBeNull();
    await press(mark);

    expect(control('Viewed src/a.ts')).not.toBeNull();
    expect(text()).toContain('@@ -20,3 +20,4 @@');
    expect(tickedFiles()).toBe(1);
  });

  it('goes back from a file to the list, and from the list out of the screen', async () => {
    stubViewport(true);
    const onClose = vi.fn();
    await mount(screen({ changes: [FILE_A, FILE_B], onClose }));
    await openOnPhone('a.ts');
    const backs = (): HTMLElement[] => [
      ...document.querySelectorAll<HTMLElement>('[aria-label="Back"]'),
    ];
    expect(backs()).toHaveLength(2);

    await afterPopstate(() => void press(backs()[1]!), 'the file');
    expect(text()).not.toContain('@@');
    expect(onClose).not.toHaveBeenCalled();

    await afterPopstate(() => void press(backs()[0]!), 'the list');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('comments on the whole file from its ⋯', async () => {
    stubViewport(true);
    const ctl = review();
    await mount(screen({ changes: [FILE_A], review: ctl }));
    await openOnPhone('a.ts');

    await press(must('More for this file'));
    await press(must('Comment on the file'));
    await typeInto(editor(), 'Split this file');
    await press(must('Add to review'));

    expect(ctl.add).toHaveBeenCalledWith(
      expect.objectContaining({ side: 'file', body: 'Split this file' }),
    );
  });

  it('leaves the file’s page when the file is no longer changed', async () => {
    stubViewport(true);
    await mount(screen({ changes: [FILE_A, FILE_B] }));
    await openOnPhone('b.ts');

    await update(screen({ changes: [FILE_A] }));

    expect(control('Next file')).toBeNull();
    expect(text()).toContain('1 file');
  });

  it('brings the file Next picks into view, out of a folded group too, with the arrows outside the scroll', async () => {
    stubViewport(true);
    await mount(
      screen({
        changes: [FILE_A],
        elsewhere: [
          {
            folder: '/repo/other',
            changes: [FILE_B],
            upstreamBase: null,
            baseSha: null,
          },
        ],
      }),
    );
    writeThreadFlag(
      reviewFoldsOf(THREAD),
      'changes-fold:folder:/repo/other',
      true,
    );
    await openOnPhone('a.ts');
    shown.length = 0;

    await press(must('Next file'));

    expect(shown).toHaveLength(1);
    expect(shown[0]).toContain('@@ -1,2 +1,2 @@');
    expect(must('Next file').closest('[data-slot="review-feed"]')).toBeNull();
  });

  it('still adds comments and sends the review', async () => {
    stubViewport(true);
    const ctl = review({ comments: [comment({ id: 'c1', number: 1 })] });
    await mount(screen({ changes: [FILE_A], review: ctl }));
    await openOnPhone('a.ts');

    await press(must('Comment on new line 21'));
    await typeInto(editor(), 'Narrow comment');
    await press(must('Add to review'));
    expect(ctl.add).toHaveBeenCalledWith(
      expect.objectContaining({ startLine: 21, body: 'Narrow comment' }),
    );

    await press(sendHeader());
    await press(must('Send review'));
    expect(ctl.send).toHaveBeenCalledWith(null, { outdated: [], moved: [] });
  });
});

describe('ChangesReviewDialog — what the list is measured against', () => {
  it.each([false, true])(
    'says above the files why the count may be too high, on a phone too (phone: %s)',
    async (phone) => {
      stubViewport(phone);
      const plan = changesPlanOf({
        folders: [
          {
            folder: FOLDER,
            primary: true,
            changes: [FILE_A],
            upstreamBase: null,
            pullRequest: null,
            mayRepeat: ['fix/one'],
          },
        ],
        pullRequests: [],
        byKey: new Map(),
      });
      await mount(screen({ plan }));

      expect(
        document.querySelector('[data-slot="review-figures"]')!.textContent,
      ).toBe('≈1 file');

      const reading = changesReadingOf({
        plan,
        incomplete: 'Git gave no answer about large.',
      });
      await update(screen({ plan, reading }));
      expect(
        document.querySelector('[data-slot="review-figures"]')!.textContent,
      ).toBe('1 file read · total unknown');
      const why = document.querySelector('[data-slot="review-may-repeat"]')!;
      expect(why.textContent).toContain('some files may be counted twice');
      expect(
        why.compareDocumentPosition(
          document.querySelector('[data-slot="review-group"]')!,
        ) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    },
  );

  it('names the base it measured against and the ref it came from, not the start', async () => {
    await mount(
      screen({ upstreamBase: { sha: 'c'.repeat(40), ref: 'origin/master' } }),
    );
    expect(
      document.querySelector('[data-slot="review-scope"]')?.textContent,
    ).toBe('against origin/master');
    await pick('How this is compared');

    expect(text()).toContain('Working tree against ' + 'c'.repeat(12));
    expect(text()).toContain('origin/master');
    expect(text()).toContain('This chat started at ' + 'a'.repeat(12));
    expect(text()).not.toContain('Working tree against ' + 'a'.repeat(12));
    expect(text()).not.toMatch(/pulled/i);
  });

  it('claims neither a count nor a clean folder when there is no commit to compare with', async () => {
    await mount(
      screen({
        startSha: null,
        plan: changesPlanOf({
          folders: [],
          pullRequests: undefined,
          byKey: new Map(),
        }),
      }),
    );

    expect(text()).toContain('Geniro cannot tell what changed');
    await pick('How this is compared');
    expect(text()).toContain('nothing to compare against');
    expect(text()).not.toContain('0 files');
    expect(text()).not.toContain('Nothing has changed');
  });

  it('says the checkout moved off the start, which outranks a shared base', async () => {
    await mount(
      screen({
        movedOffStart: true,
        upstreamBase: { sha: 'c'.repeat(40), ref: 'origin/main' },
      }),
    );
    expect(
      document.querySelector('[data-slot="review-scope"]')?.textContent,
    ).toBe('only what is not committed yet');
    await pick('How this is compared');

    expect(text()).toContain('moved off ' + 'a'.repeat(12));
    expect(text()).not.toContain('Working tree against ' + 'c'.repeat(12));
  });
});

describe('ChangesReviewDialog — the thread’s other work folders', () => {
  const WORKTREE = '/repo/.claude/worktrees/cw-1256-padding';
  const elsewhereFile = change({
    path: 'src/a.ts',
    diff: TS_BODY.replace('extra = 4', 'extra = 5'),
    added: 2,
    removed: 1,
  });

  it('lists a worktree’s files under the worktree’s name, apart from the folder’s own', async () => {
    await mount(
      screen({
        changes: [FILE_A],
        elsewhere: [
          {
            folder: WORKTREE,
            changes: [elsewhereFile],
            upstreamBase: null,
            baseSha: null,
          },
        ],
      }),
    );

    expect(text()).toContain('cw-1256-padding');
    expect(text()).toContain('a worktree this chat’s agents worked in');
    expect(document.querySelectorAll('[data-path="src/a.ts"]')).toHaveLength(2);
  });

  it('still lists a worktree when the thread’s own folder could not be read, and says why', async () => {
    await mount(
      screen({
        changes: [],
        unavailableReason: 'The commit this chat started at is no longer here.',
        elsewhere: [
          {
            folder: WORKTREE,
            changes: [elsewhereFile],
            upstreamBase: null,
            baseSha: null,
          },
        ],
      }),
    );

    expect(text()).toContain(
      'The commit this chat started at is no longer here.',
    );
    expect(document.querySelector('[data-path="src/a.ts"]')).not.toBeNull();
    expect(text()).not.toContain('Nothing has changed in this folder');
  });

  it('makes a comment in a worktree’s file in that worktree’s folder', async () => {
    const ctl = review();
    await mount(
      screen({
        changes: [],
        review: ctl,
        elsewhere: [
          {
            folder: WORKTREE,
            changes: [elsewhereFile],
            upstreamBase: null,
            baseSha: null,
          },
        ],
      }),
    );

    await press(must('Comment on new line 21'));
    await typeInto(editor(), 'In the worktree');
    await press(must('Add to review'));

    expect(ctl.add).toHaveBeenCalledWith(
      expect.objectContaining({
        folder: WORKTREE,
        path: 'src/a.ts',
        startLine: 21,
      }),
    );
  });
});

describe('ChangesReviewDialog — comments outside the diff', () => {
  const linesFrom = (from: number, to: number, text: (n: number) => string) =>
    Array.from({ length: to - from + 1 }, (_, i) => text(from + i));

  it('places a comment on a revealed line beside it, not as Outdated', async () => {
    const readFileLines = vi.fn(
      async (request: ReadFileLinesRequest): Promise<FileLines> => ({
        lines: linesFrom(
          request.from,
          request.to,
          (n) => 'const line' + n + ' = 0;',
        ),
        total: 40,
        unavailableReason: null,
      }),
    );
    const ctl = review({
      comments: [
        sent({
          startLine: 7,
          endLine: 7,
          quote: 'const line7 = 0;',
          body: 'On a revealed line',
        }),
      ],
    });
    await mount(screen({ changes: [FILE_A], review: ctl, readFileLines }));

    await press(must('Show 19 more lines above'));

    expect(text()).toContain('On a revealed line');
    expect(text()).not.toContain('Outdated');
  });

  it('does not call a comment Outdated when its lines outside the diff still read the same on disk', async () => {
    const readFileLines = vi.fn(
      async (request: ReadFileLinesRequest): Promise<FileLines> => ({
        lines: linesFrom(request.from, Math.min(request.to, 40), (line) =>
          line === 30 ? 'const kept = 1;' : `line ${line}`,
        ),
        total: 40,
        unavailableReason: null,
      }),
    );
    const ctl = review({
      comments: [
        sent({
          startLine: 30,
          endLine: 30,
          quote: 'const kept = 1;',
          body: 'Far below',
        }),
      ],
    });
    await mount(screen({ changes: [FILE_A], review: ctl, readFileLines }));
    await act(async () => {
      await Promise.resolve();
    });

    expect(readFileLines).toHaveBeenCalledWith(
      expect.objectContaining({ path: 'src/a.ts', at: 'worktree' }),
    );
    expect(text()).toContain('Far below');
    expect(text()).not.toContain('Outdated');
  });

  it('lists a draft on a file that is no longer changed, where it can still be deleted', async () => {
    const ctl = review({
      comments: [comment({ path: 'src/gone.ts', body: 'On a vanished file' })],
    });
    await mount(screen({ changes: [FILE_A], review: ctl }));

    expect(text()).toContain('No longer changed');
    expect(text()).toContain('On a vanished file');
    await press(must('Delete'));
    expect(ctl.remove).toHaveBeenCalledWith('c1');
  });
});

describe('ChangesReviewDialog — hidden characters', () => {
  const HIDDEN = change({
    path: 'src/c.ts',
    diff: [
      'diff --git a/src/c.ts b/src/c.ts',
      'index 1111111..2222222 100644',
      '--- a/src/c.ts',
      '+++ b/src/c.ts',
      '@@ -10,1 +10,1 @@',
      '-export const c10 = 10;',
      '+export const c10 = "a\u200Bb\u202Ec";',
    ].join('\n'),
    added: 1,
    removed: 1,
  });

  it('shows them in a diff row as marks, and a comment stored without them still sits at its line', async () => {
    await mount(
      screen({
        changes: [HIDDEN],
        review: review({
          comments: [
            comment({
              path: 'src/c.ts',
              startLine: 10,
              endLine: 10,
              quote: 'export const c10 = "abc";',
              body: 'Hidden characters here',
            }),
          ],
        }),
      }),
    );

    const marks = [
      ...document.querySelectorAll<HTMLElement>('[data-hidden-char]'),
    ].map((el) => el.dataset.hiddenChar);
    expect(marks).toEqual(['U+200B', 'U+202E']);
    expect(text()).toContain('"a<U+200B>b<U+202E>c";');
    expect(text()).not.toMatch(/[\u200B\u202E]/);
    expect(text()).toContain('Hidden characters here');
    expect(text()).not.toContain('Outdated');
  });

  it('shows them in lines read around a hunk and in an outdated comment’s quote', async () => {
    const readFileLines = vi.fn(
      async (request: ReadFileLinesRequest): Promise<FileLines> => ({
        lines: Array.from({ length: request.to - request.from + 1 }, (_, i) =>
          request.from + i === 7 ? 'x\u202Ey' : 'plain',
        ),
        total: 40,
        unavailableReason: null,
      }),
    );
    await mount(
      screen({
        changes: [FILE_A],
        readFileLines,
        review: review({
          comments: [
            sent({ quote: 'gone\u200Bline', body: 'On code that went' }),
          ],
        }),
      }),
    );

    await press(must('Show 19 more lines above'));

    expect(text()).toContain('x<U+202E>y');
    expect(text()).toContain('gone<U+200B>line');
    expect(text()).not.toMatch(/[\u200B\u202E]/);
  });
});

describe('ChangesReviewDialog — opened from the transcript', () => {
  it('says a comment it was opened at no longer exists', async () => {
    await mount(screen({ changes: [FILE_A], focusComment: 4 }));

    expect(text()).toContain('Comment #4 was deleted.');
  });
});

async function typeIntoFilter(
  field: HTMLInputElement,
  value: string,
): Promise<void> {
  const setValue = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    'value',
  )!.set!;
  await act(async () => {
    setValue.call(field, value);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

describe('ChangesReviewDialog — the tree of pull requests and folders', () => {
  const REF: PullRequestRef = {
    owner: 'acme',
    repo: 'web',
    number: 2,
    url: 'https://github.com/acme/web/pull/2',
  };
  const DOC = change({
    path: 'docs/guide.md',
    diff: [
      'diff --git a/docs/guide.md b/docs/guide.md',
      'index 1..2 100644',
      '--- a/docs/guide.md',
      '+++ b/docs/guide.md',
      '@@ -1 +1 @@',
      '-old guide',
      '+new guide',
    ].join('\n'),
    added: 1,
    removed: 1,
  });
  const treePlan = (
    files: GitChange[] = [FILE_A, FILE_B, DOC],
  ): ChangesPlan => ({
    roots: [
      {
        kind: 'pull-request',
        key: pullRequestRootKey(REF),
        result: { ref: REF, pullRequest: infoTitled(REF, 'Tree work') },
        local: {
          folder: FOLDER,
          primary: true,
          changes: files,
          upstreamBase: null,
          pullRequest: { repository: 'acme/web', headRefName: 'feat/2' },
        },
      },
    ],
    merged: [],
    pending: 0,
    omitted: 0,
    hasPullRequests: true,
  });
  const NOTE = change({ path: 'note.txt', status: 'untracked' });
  /** The pull request beside a worktree, so both get a heading. */
  const twoPlaces = (): ChangesPlan => {
    const plan = treePlan();
    return {
      ...plan,
      roots: [
        ...plan.roots,
        {
          kind: 'folder',
          key: 'folder:/work/notes',
          reading: {
            folder: '/work/notes',
            primary: false,
            changes: [NOTE],
            upstreamBase: null,
            pullRequest: null,
          },
        },
      ],
    };
  };
  const items = (): HTMLElement[] => [
    ...document.querySelectorAll<HTMLElement>(
      '[role="tree"] [role="treeitem"]',
    ),
  ];
  const item = (label: string): HTMLElement | undefined =>
    items().find((one) => one.textContent?.includes(label));
  const key = async (target: HTMLElement, name: string): Promise<void> => {
    await act(async () => {
      target.dispatchEvent(
        new KeyboardEvent('keydown', { key: name, bubbles: true }),
      );
    });
  };

  const scrolled = vi.fn();
  beforeEach(() => {
    localStorage.clear();
    scrolled.mockClear();
    Element.prototype.scrollIntoView = scrolled;
  });
  afterEach(() => {
    delete (Element.prototype as Partial<Element>).scrollIntoView;
  });

  it('gives a lone pull request no heading: the title names it and ⋯ opens it', async () => {
    const opened = vi.spyOn(window, 'open').mockReturnValue(null);
    await mount(screen({ plan: treePlan() }));

    expect(item('#2')).toBeUndefined();
    expect(document.querySelector('[data-slot="review-group-heading"]')).toBe(
      null,
    );
    expect(
      document.querySelector('[data-slot="review-scope"]')?.textContent,
    ).toBe('#2 · merged · Tree work');

    await pick('Open #2 on GitHub');
    expect(opened.mock.calls[0]?.[0]).toBe(REF.url);
    opened.mockRestore();
  });

  it('folds and unfolds every heading and folder from ⋯', async () => {
    await mount(screen({ plan: twoPlaces() }));

    await pick('Collapse all');
    expect(items()).toHaveLength(2);

    await pick('Expand all');
    expect(item('guide.md')).not.toBeUndefined();
    expect(item('note.txt')).not.toBeUndefined();
  });

  it('roots the tree at the pull request, its files under their folders, and folds the pull request away on a press', async () => {
    await mount(screen({ plan: twoPlaces() }));

    const root = item('#2')!;
    expect(root.getAttribute('aria-level')).toBe('1');
    expect(root.getAttribute('aria-expanded')).toBe('true');
    expect(item('src')?.getAttribute('aria-level')).toBe('2');
    expect(item('a.ts')?.getAttribute('aria-level')).toBe('3');

    await act(async () => {
      root.click();
    });

    expect(item('#2')?.getAttribute('aria-expanded')).toBe('false');
    expect(item('a.ts')).toBeUndefined();
    expect(document.querySelector('[data-path="src/a.ts"]')).toBeNull();
  });

  describe('marks of what was viewed and commented', () => {
    const marks = (
      label: string,
    ): { viewed: boolean; comments: string | null } => {
      const row = item(label)!;
      return {
        viewed: row.querySelector('[data-slot="tree-viewed"]') !== null,
        comments:
          row
            .querySelector('[data-slot="tree-comments"]')
            ?.getAttribute('aria-label') ?? null,
      };
    };

    it('ticks a viewed file, and its folder and pull request once every file inside is viewed', async () => {
      await mount(screen({ plan: twoPlaces() }));

      await press(must('Mark as viewed src/a.ts'));
      expect(marks('a.ts').viewed).toBe(true);
      expect(marks('src').viewed).toBe(false);
      expect(marks('#2').viewed).toBe(false);

      await press(must('Mark as viewed src/b.ts'));
      expect(marks('src').viewed).toBe(true);
      expect(marks('#2').viewed).toBe(false);

      await press(must('Mark as viewed docs/guide.md'));
      expect(marks('#2').viewed).toBe(true);
    });

    it('keeps the comments of one path in two pull requests apart', async () => {
      const other: PullRequestRef = {
        owner: 'acme',
        repo: 'web',
        number: 3,
        url: 'https://github.com/acme/web/pull/3',
      };
      const plan = treePlan([FILE_A]);
      await mount(
        screen({
          plan: {
            ...plan,
            roots: [
              ...plan.roots,
              {
                kind: 'pull-request',
                key: pullRequestRootKey(other),
                result: { ref: other, pullRequest: infoTitled(other, 'Other') },
                local: {
                  folder: '/work/other',
                  primary: false,
                  changes: [FILE_A],
                  upstreamBase: null,
                  pullRequest: {
                    repository: 'acme/web',
                    headRefName: 'feat/3',
                  },
                },
              },
            ],
          },
          review: review({
            comments: [comment({ folder: '/work/other', path: 'src/a.ts' })],
          }),
        }),
      );

      const rows = items().filter((one) => one.textContent?.includes('a.ts'));
      expect(rows).toHaveLength(2);
      expect(rows[0]!.querySelector('[data-slot="tree-comments"]')).toBeNull();
      expect(
        rows[1]!
          .querySelector('[data-slot="tree-comments"]')
          ?.getAttribute('aria-label'),
      ).toBe('1 comment, not sent');
    });
  });

  describe('following the feed', () => {
    const feed = (): HTMLElement =>
      document.querySelector<HTMLElement>('[data-slot="review-feed"]')!;
    const laidOut = (tops: Record<string, number>): void => {
      const rect = (top: number): DOMRect => ({
        top,
        bottom: top + 200,
        left: 0,
        right: 0,
        height: 200,
        width: 0,
        x: 0,
        y: top,
        toJSON: () => ({}),
      });
      feed().getBoundingClientRect = () => rect(100);
      for (const card of document.querySelectorAll<HTMLElement>(
        '[data-review-key]',
      )) {
        const key = card.getAttribute('data-review-key')!;
        const entry = Object.entries(tops).find(([path]) =>
          key.endsWith(`\0${path}`),
        );
        card.getBoundingClientRect = () => rect(entry?.[1] ?? 5000);
      }
    };
    const scroll = async (): Promise<void> => {
      await act(async () => {
        feed().dispatchEvent(new Event('scroll'));
        await Promise.resolve();
      });
    };
    const current = (): string[] =>
      items()
        .filter((one) => one.getAttribute('aria-current') === 'true')
        .map((one) => one.textContent ?? '');

    beforeEach(() => {
      vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => {
        queueMicrotask(() => run(0));
        return 1;
      });
      vi.stubGlobal('cancelAnimationFrame', () => undefined);
    });
    afterEach(() => {
      vi.unstubAllGlobals();
    });

    it('marks in the tree the file at the top of the feed as it scrolls', async () => {
      await mount(screen({ plan: treePlan() }));

      laidOut({ 'docs/guide.md': -800, 'src/a.ts': -300, 'src/b.ts': 120 });
      await scroll();
      expect(current()).toEqual([expect.stringContaining('b.ts')]);
      expect(scrolled.mock.contexts.at(-1)).toBe(item('b.ts'));

      laidOut({ 'docs/guide.md': -800, 'src/a.ts': 90, 'src/b.ts': 400 });
      await scroll();
      expect(current()).toEqual([expect.stringContaining('a.ts')]);
    });
  });

  it('walks the tree with the arrow keys, folds with Left, unfolds with Right and opens a file with Enter', async () => {
    await mount(screen({ plan: twoPlaces() }));
    const root = item('#2')!;

    await key(root, 'ArrowLeft');
    expect(item('#2')?.getAttribute('aria-expanded')).toBe('false');
    await key(item('#2')!, 'ArrowRight');
    expect(item('#2')?.getAttribute('aria-expanded')).toBe('true');
    await key(item('#2')!, 'ArrowRight');
    expect(document.activeElement).toBe(item('docs'));
    await key(item('docs')!, 'ArrowDown');
    await key(item('guide.md')!, 'Enter');

    expect(item('guide.md')?.getAttribute('aria-selected')).toBe('true');
    expect(item('a.ts')?.getAttribute('aria-selected')).toBe('false');
    expect(scrolled.mock.contexts).toContain(
      [...document.querySelectorAll('[data-review-key]')].find((element) =>
        element.textContent?.includes('guide.md'),
      ),
    );
  });

  it('folds a pull request from its heading on a phone, which names its state', async () => {
    stubViewport(true);
    await mount(screen({ plan: twoPlaces() }));

    const heading = document.querySelector<HTMLButtonElement>(
      '[data-slot="review-group-heading"] button[aria-expanded]',
    )!;
    expect(heading.getAttribute('aria-expanded')).toBe('true');
    expect(heading.textContent).toContain('merged');
    expect(text()).toContain('guide.md');

    await press(heading);

    expect(heading.getAttribute('aria-expanded')).toBe('false');
    expect(text()).not.toContain('guide.md');
    expect(text()).toContain('note.txt');
  });

  it('lists the files flat on a phone, each with its folder and comments, and a press opens one', async () => {
    stubViewport(true);
    await mount(
      screen({
        plan: treePlan(),
        review: review({ comments: [comment({ pullRequest: 'acme/web#2' })] }),
      }),
    );
    const row = [
      ...document.querySelectorAll('[data-slot="review-file-row"]'),
    ].find((one) => one.textContent?.includes('a.ts'));
    expect(row?.textContent).toContain('src');
    expect(row?.textContent).toContain('1 comment, not sent');

    await openOnPhone('guide.md');

    expect(text()).toContain('new guide');
    expect(text()).not.toContain('const b = 3;');
  });
});

describe('ChangesReviewDialog — the file filter', () => {
  it('leaves the dialog buttons alone while the filter is typed, and narrows the list to the match', async () => {
    await mount(screen());
    const filter = document.querySelector<HTMLInputElement>(
      'input[aria-label="Find a file"]',
    )!;
    const list = () =>
      document.querySelector('nav[aria-label="Changed files"]')!.textContent ??
      '';
    expect(list()).toContain('b.ts');

    await typeIntoFilter(filter, 's');
    const before = renderCounts.buttons;
    await typeIntoFilter(filter, 'src/a');

    expect(renderCounts.buttons).toBe(before);
    expect(list()).toContain('a.ts');
    expect(list()).not.toContain('b.ts');
  });
});

describe('ChangesReviewDialog — leaving for another section', () => {
  it('keeps the note for the whole review, with no room left in the browser’s storage too', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    const noteField = (): HTMLTextAreaElement =>
      document.querySelector<HTMLTextAreaElement>(
        'textarea[aria-label="Review note"]',
      )!;
    const open = async (): Promise<void> => {
      await mount(
        screen({
          review: review({
            comments: [comment()],
            note: reviewSendOf(THREAD).note,
          }),
        }),
      );
      await press(sendHeader());
    };
    try {
      await open();
      await typeInto(noteField(), 'Mind the sums');
      expect(overlaysTypedWords()).toBe('kept');

      await unmount();
      await open();
      expect(noteField().value).toBe('Mind the sums');
    } finally {
      vi.restoreAllMocks();
      reviewSendOf(THREAD).note.set('');
    }
  });

  it('asks about a comment being typed, never about a search for a file', async () => {
    await mount(screen());
    await typeIntoFilter(
      document.querySelector<HTMLInputElement>(
        'input[aria-label="Find a file"]',
      )!,
      'src/a',
    );
    expect(overlaysTypedWords()).toBeNull();

    const field = document.createElement('textarea');
    document.querySelector('[data-slot="review-feed"]')!.append(field);
    field.dispatchEvent(new Event('input', { bubbles: true }));
    expect(overlaysTypedWords()).toBe('lost');
  });
});

describe('ChangesReviewDialog — the file list’s width', () => {
  const pane = (): HTMLElement | null =>
    document.querySelector<HTMLElement>('[data-slot="review-files-pane"]');
  const handle = (): HTMLElement =>
    document.querySelector<HTMLElement>(
      '[role="separator"][aria-label="Resize the file list"]',
    )!;

  beforeEach(() => {
    localStorage.clear();
  });

  it('widens from the keyboard, remembers the width and goes back to the default on a double click', async () => {
    await mount(screen({ changes: [FILE_A] }));
    expect(handle().getAttribute('aria-valuenow')).toBe('248');

    await keyDown(handle(), { key: 'ArrowRight' });
    expect(pane()!.style.width).toBe('264px');
    expect(localStorage.getItem('review.filesWidth')).toBe('264');

    await unmount();
    await mount(screen({ changes: [FILE_A] }));
    expect(pane()!.style.width).toBe('264px');

    await act(async () => {
      handle().dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    });
    expect(pane()!.style.width).toBe('248px');
  });

  it('has no handle on a phone, where the files are the page', async () => {
    stubViewport(true);
    await mount(screen({ changes: [FILE_A] }));

    expect(pane()).toBeNull();
    expect(
      document.querySelector('[aria-label="Resize the file list"]'),
    ).toBeNull();
  });
});

describe('ChangesReviewDialog — QA round five', () => {
  const MR: PullRequestRef = {
    owner: 'group',
    repo: 'api',
    number: 9,
    url: 'https://gitlab.example.com/group/api/-/merge_requests/9',
    kind: 'gitlab',
    host: 'gitlab.example.com',
    path: 'group/api',
  };
  const GH: PullRequestRef = {
    owner: 'acme',
    repo: 'web',
    number: 2,
    url: 'https://github.com/acme/web/pull/2',
  };
  const HOST_FILE = change({
    path: 'src/host.ts',
    diff: '@@ -20,1 +20,1 @@\n-const a = 1;\n+const a = 2;',
    added: 1,
    removed: 1,
  });
  const hostPlan: ChangesPlan = {
    roots: [GH, MR].map((ref) => ({
      kind: 'pull-request' as const,
      key: pullRequestRootKey(ref),
      result: { ref, pullRequest: infoTitled(ref, 'Host') },
      local: null,
    })),
    merged: [],
    pending: 0,
    omitted: 0,
    hasPullRequests: true,
  };
  const scrolled = vi.fn();

  beforeEach(() => {
    scrolled.mockClear();
    Element.prototype.scrollIntoView = scrolled;
    vi.stubGlobal('geniro', {
      listCommits,
      getPullRequestChanges: vi.fn(async (refs: readonly PullRequestRef[]) =>
        refs.map((ref) =>
          ref.kind === 'gitlab'
            ? {
                ref,
                changes: [],
                truncated: false,
                unavailableReason: null,
                access: {
                  reason: 'cli-missing' as const,
                  cli: 'glab' as const,
                  host: 'gitlab.example.com',
                  command: ['brew', 'install', 'glab'],
                },
              }
            : {
                ref,
                changes: [HOST_FILE],
                truncated: false,
                unavailableReason: null,
              },
        ),
      ),
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    delete (Element.prototype as Partial<Element>).scrollIntoView;
  });
  const settle = async (): Promise<void> => {
    await act(async () => {
      await Promise.resolve();
    });
  };
  const frameOf = (tail: string): HTMLElement | undefined =>
    [
      ...document.querySelectorAll<HTMLElement>('[data-slot="review-group"]'),
    ].find((section) => section.getAttribute('data-group')?.endsWith(tail));

  it('says on a phone, in the list, why a pull request with no files was not read', async () => {
    stubViewport(true);
    await mount(screen({ plan: hostPlan }));
    await settle();

    expect(frameOf('group/api!9')!.textContent).toMatch(/glab/);
    expect(
      frameOf('acme/web#2')?.querySelector('[data-slot="review-file-row"]'),
    ).not.toBeNull();
  });

  it('opens no comment editor in an archived thread and says why', async () => {
    await mount(screen({ changes: [FILE_A], archived: true }));

    expect(document.querySelector('[aria-label^="Comment on"]')).toBeNull();
    expect(document.querySelector('[data-slot="review-line-add"]')).toBeNull();
    expect(text()).toContain('This chat is archived — unarchive it to comment');
  });

  it('tells the send which drafts are outdated', async () => {
    const ctl = review({
      comments: [
        comment({ id: 'kept' }),
        comment({
          id: 'old',
          number: 2,
          quote: 'gone();',
        }),
      ],
    });
    await mount(screen({ changes: [FILE_A], review: ctl }));

    await press(sendHeader());
    await press(must('Send review'));

    expect(ctl.send).toHaveBeenCalledWith(null, {
      outdated: ['old'],
      moved: [],
    });
  });
});

describe('ChangesReviewDialog — QA round six', () => {
  const REF: PullRequestRef = {
    owner: 'acme',
    repo: 'web',
    number: 2,
    url: 'https://github.com/acme/web/pull/2',
  };
  const plan = (): ChangesPlan => ({
    roots: [
      {
        kind: 'pull-request',
        key: pullRequestRootKey(REF),
        result: { ref: REF, pullRequest: infoTitled(REF, 'Framed') },
        local: {
          folder: FOLDER,
          primary: true,
          changes: [FILE_A],
          upstreamBase: null,
          pullRequest: { repository: 'acme/web', headRefName: 'feat/2' },
        },
      },
    ],
    merged: [],
    pending: 0,
    omitted: 0,
    hasPullRequests: true,
  });

  it('shows a comment on a file the pull request no longer holds inside that pull request’s frame, once, with its controls', async () => {
    const ctl = review({
      comments: [
        comment({ id: 'gone', path: 'src/gone.ts', body: 'Was here' }),
      ],
    });
    await mount(screen({ plan: plan(), review: ctl }));

    const frame = document.querySelector<HTMLElement>(
      '[data-slot="review-group"]',
    )!;
    const block = frame.querySelector<HTMLElement>(
      '[data-slot="review-gone-comments"]',
    )!;
    expect(block.textContent).toContain('No longer in this pull request');
    expect(block.textContent).toContain('src/gone.ts');
    expect(block.textContent).toContain('Was here');
    expect(
      document.querySelectorAll('[data-slot="review-gone-comments"]'),
    ).toHaveLength(1);
    expect(text()).not.toContain('No longer changed');

    await press(
      [...block.querySelectorAll<HTMLElement>('button')].find(
        (button) => button.textContent?.trim() === 'Delete',
      )!,
    );
    expect(ctl.remove).toHaveBeenCalledWith('gone');
  });
});

describe('splitName', () => {
  it('keeps a short name whole', () => {
    expect(splitName('a.ts')).toEqual(['a.ts', '']);
  });

  it('keeps the extension whole, from the first dot', () => {
    expect(splitName('agents-panel.spec.tsx')).toEqual([
      'agents-panel',
      '.spec.tsx',
    ]);
    expect(splitName('use-thread-pull-requests.ts')).toEqual([
      'use-thread-pull-requests',
      '.ts',
    ]);
  });
});

describe('fitName', () => {
  const upTo = (room: number) => (candidate: string) =>
    candidate.length <= room;

  it('keeps a name that fits whole', () => {
    expect(fitName('Chats.spec.tsx', upTo(20))).toBe('Chats.spec.tsx');
  });

  it('cuts the start behind one ellipsis with nothing between it and the extension', () => {
    expect(fitName('agents-panel.spec.tsx', upTo(14))).toBe('agen….spec.tsx');
  });

  it('keeps the extension whole when even that leaves no room for the start', () => {
    expect(fitName('Chats.spec.tsx', upTo(7))).toBe('….spec.tsx');
    expect(fitName('Chats.spec.tsx', upTo(3))).toBe('….spec.tsx');
  });
});

describe('ChangesReviewDialog — a comment’s actions above the keyboard', () => {
  const SCROLLS = /(^|\s)overflow-(?:[xy]-)?(?:auto|scroll|hidden)(\s|$)/;

  /** The boxes between a comment editor's actions row and the feed that a `position: sticky` row would stick in instead. */
  async function boxesTrappingTheRow(): Promise<string[]> {
    await press(must('Add a comment on new line 21'));
    const row = document.querySelector<HTMLElement>(
      '[data-slot="review-comment-editor"] [data-keyboard-actions]',
    )!;
    expect(row).not.toBeNull();
    const trapping: string[] = [];
    let node = row.parentElement;
    while (node !== null && node.getAttribute('data-slot') !== 'review-feed') {
      if (SCROLLS.test(node.className)) {
        trapping.push(node.className);
      }
      node = node.parentElement;
    }
    expect(node).not.toBeNull();
    return trapping;
  }

  it('docks in the feed from inside a pull request’s frame', async () => {
    const REF: PullRequestRef = {
      owner: 'acme',
      repo: 'web',
      number: 2,
      url: 'https://github.com/acme/web/pull/2',
    };
    await mount(
      screen({
        plan: {
          roots: [
            {
              kind: 'pull-request',
              key: pullRequestRootKey(REF),
              result: { ref: REF, pullRequest: infoTitled(REF, 'Framed') },
              local: {
                folder: FOLDER,
                primary: true,
                changes: [FILE_A],
                upstreamBase: null,
                pullRequest: { repository: 'acme/web', headRefName: 'feat/2' },
              },
            },
          ],
          merged: [],
          pending: 0,
          omitted: 0,
          hasPullRequests: true,
        },
      }),
    );

    expect(await boxesTrappingTheRow()).toEqual([]);
  });
});

describe('ChangesReviewDialog — the commits of each group', () => {
  const COMMIT: CommitEntry = {
    sha: 'e'.repeat(40),
    authorName: 'Ada Lovelace',
    authorEmail: 'ada@example.com',
    committedAt: '2026-11-24T10:00:00.000Z',
    subject: 'feat: pad the total',
    coAuthors: [],
    agentLine: null,
    signature: 'none',
  };
  const answered = (commits: CommitEntry[]): CommitList => ({
    commits,
    truncated: false,
    unavailableReason: null,
  });
  const foldHeads = (): string[] =>
    [
      ...document.querySelectorAll<HTMLElement>(
        '[data-slot="commits-fold"] > button',
      ),
    ].map((head) => head.textContent ?? '');

  it('lists the commits of the chat’s folder past the base its changes are measured against', async () => {
    listCommits.mockResolvedValue(answered([COMMIT]));
    await mount(screen());
    expect(listCommits).not.toHaveBeenCalled();

    await pick('Commits');

    expect(listCommits).toHaveBeenCalledExactlyOnceWith(FOLDER, BASE, THREAD);
    expect(foldHeads()).toEqual(['Commits (1)']);
    expect(
      document.querySelector('[data-slot="commit-row"]')?.textContent,
    ).toContain('feat: pad the total');
  });

  it('opens the commits as a page over the list on a phone', async () => {
    stubViewport(true);
    listCommits.mockResolvedValue(answered([COMMIT]));
    await mount(screen());

    await pick('Commits');

    expect(foldHeads()).toEqual(['Commits (1)']);
    expect(document.querySelectorAll('[aria-label="Back"]')).toHaveLength(2);
  });

  it('asks the host for a pull request’s commits only when they are opened', async () => {
    const ref: PullRequestRef = {
      owner: 'acme',
      repo: 'web',
      number: 2,
      url: 'https://github.com/acme/web/pull/2',
    };
    getPullRequestCommits.mockResolvedValue([
      { ref, ...answered([COMMIT, { ...COMMIT, sha: 'f'.repeat(40) }]) },
    ]);
    window.geniro = createPreloadStub({
      getPullRequestChanges: async (refs) =>
        refs.map((one) => ({
          ref: one,
          changes: [FILE_A],
          truncated: false,
          unavailableReason: null,
        })),
      listCommits,
      getPullRequestCommits,
    });
    await mount(
      screen({
        changes: [],
        unavailableReason: 'git could not read this folder’s changes.',
        host: {
          pullRequests: [{ ref, title: 'Pad the total' }],
          omitted: 0,
        },
      }),
    );

    expect(getPullRequestCommits).not.toHaveBeenCalled();
    expect(listCommits).not.toHaveBeenCalled();

    await pick('Commits');

    expect(getPullRequestCommits).toHaveBeenCalledExactlyOnceWith([ref]);
    expect(foldHeads()).toEqual(['Commits (2)']);
  });
});

describe('ChangesReviewDialog — what a reopened review remembers', () => {
  const reopen = async (props: ScreenInput): Promise<void> => {
    await unmount();
    await mount(props);
  };
  const fold = (path: string): HTMLElement => must(`Fold ${path}`);

  it('keeps a folded file folded', async () => {
    await mount(screen());
    await press(fold('src/a.ts'));
    expect(text()).not.toContain('@@ -20,3 +20,4 @@');

    await reopen(screen());

    expect(text()).not.toContain('@@ -20,3 +20,4 @@');
    expect(text()).toContain('@@ -1,2 +1,2 @@');
  });

  it('scrolls a wide screen back to the file that was picked', async () => {
    const scrolled: string[] = [];
    Element.prototype.scrollIntoView = function (this: Element) {
      scrolled.push(this.getAttribute('data-review-key') ?? '');
    };
    await mount(screen());
    await press(
      [...document.querySelectorAll<HTMLElement>('[role="treeitem"]')].find(
        (item) => item.textContent?.includes('b.ts'),
      )!,
    );
    scrolled.length = 0;

    await reopen(screen());

    expect(scrolled.filter((key) => key !== '')).toEqual([
      expect.stringContaining('src/b.ts'),
    ]);
  });

  it('brings back a comment being written, on the same lines', async () => {
    await mount(screen());
    await press(must('Comment on new line 21'));
    await typeInto(editor(), 'Half written comment');

    await reopen(screen());

    expect(editor().value).toBe('Half written comment');
  });

  it('brings back a comment being written on a whole file', async () => {
    await mount(screen());
    await press(must('Comment on src/b.ts'));
    await typeInto(editor(), 'About the whole file');

    await reopen(screen());

    expect(editor().value).toBe('About the whole file');
  });

  it('closes the field on Escape and keeps the words for the next opening of those lines', async () => {
    const onClose = vi.fn();
    await mount(screen({ onClose }));
    await press(must('Comment on new line 21'));
    await typeInto(editor(), 'Half written comment');

    await keyDown(editor(), { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
    expect(
      document.querySelector('textarea[aria-label="Review comment"]'),
    ).toBeNull();

    await reopen(screen());
    expect(
      document.querySelector('textarea[aria-label="Review comment"]'),
    ).toBeNull();
    await press(must('Comment on new line 21'));
    expect(editor().value).toBe('Half written comment');
  });

  it('gives the keyboard back to the line number that opened the field', async () => {
    await mount(screen());
    must('Comment on new line 21').focus();
    await press(must('Comment on new line 21'));
    expect(document.activeElement).toBe(editor());

    await keyDown(editor(), { key: 'Escape' });

    expect(document.activeElement).toBe(must('Comment on new line 21'));
  });

  it('keeps the keyboard inside the screen when Escape closes a field restored with it', async () => {
    await mount(screen());
    await press(must('Comment on new line 21'));
    await typeInto(editor(), 'For later');
    await unmount();
    const outside = document.body.appendChild(document.createElement('button'));
    outside.focus();

    await mount(screen());
    editor().focus();
    await keyDown(editor(), { key: 'Escape' });

    expect(document.activeElement).toBe(must('Comment on new line 21'));
    outside.remove();
  });

  it('gives the keyboard to the file’s comment button, and to the screen when a field stands on no line', async () => {
    await mount(screen());
    must('Comment on src/a.ts').focus();
    await press(must('Comment on src/a.ts'));
    await keyDown(editor(), { key: 'Escape' });
    expect(document.activeElement).toBe(must('Comment on src/a.ts'));

    await press(must('Comment on new line 22'));
    await typeInto(editor(), 'Gone soon');
    await reopen(screen({ changes: [FILE_A_EDITED, FILE_B] }));
    editor().focus();
    await keyDown(editor(), { key: 'Escape' });

    expect(document.activeElement?.closest('[role="dialog"]')).not.toBeNull();
  });

  it('forgets the words on Cancel', async () => {
    await mount(screen());
    await press(must('Comment on new line 21'));
    await typeInto(editor(), 'Never mind');

    await press(must('Cancel'));
    await reopen(screen());
    await press(must('Comment on new line 21'));

    expect(editor().value).toBe('');
  });

  it('keeps nothing of a comment that was added', async () => {
    const add = vi.fn(async () => undefined);
    await mount(screen({ review: review({ add }) }));
    await press(must('Comment on new line 21'));
    await typeInto(editor(), 'Sent off');
    await press(must('Add to review'));
    expect(add).toHaveBeenCalledTimes(1);

    await reopen(screen());

    expect(
      document.querySelector('textarea[aria-label="Review comment"]'),
    ).toBeNull();
    await press(must('Comment on new line 21'));
    expect(editor().value).toBe('');
  });

  it('brings back an edit of a comment being rewritten', async () => {
    const props = screen({ review: review({ comments: [comment()] }) });
    await mount(props);
    await press(must('Edit'));
    await typeInto(editor(), 'Extract it, and test it.');

    await reopen(props);

    expect(editor().value).toBe('Extract it, and test it.');
  });

  it('quotes the lines that were picked when the diff moved under the comment', async () => {
    const add = vi.fn(async () => undefined);
    await mount(screen({ review: review({ add }) }));
    await press(must('Comment on new line 22'));
    await typeInto(editor(), 'Why this?');

    await reopen(
      screen({ changes: [FILE_A_EDITED, FILE_B], review: review({ add }) }),
    );
    await press(must('Add to review'));

    expect(add).toHaveBeenCalledWith(
      expect.objectContaining({ quote: 'const extra = 4;', startLine: 22 }),
    );
  });

  const withDiff = (from: string, to: string): ScreenInput =>
    screen({
      changes: [{ ...FILE_A, diff: TS_BODY.replace(from, to) }, FILE_B],
    });
  const rowAbove = (field: HTMLElement): string =>
    field.closest('[data-slot="review-line-extras"]')?.previousElementSibling
      ?.textContent ?? '';

  it('moves a comment being written along with its line', async () => {
    const add = vi.fn(async () => undefined);
    await mount(screen({ review: review({ add }) }));
    await press(must('Comment on new line 22'));
    await typeInto(editor(), 'Why this?');

    await reopen({
      ...withDiff(' const a = 1;', ' const a = 1;\n+const before = 0;'),
      review: review({ add }),
    });

    expect(editor().value).toBe('Why this?');
    expect(rowAbove(editor())).toContain('const extra = 4;');
    await press(must('Add to review'));
    expect(add).toHaveBeenCalledWith(
      expect.objectContaining({
        startLine: 23,
        endLine: 23,
        quote: 'const extra = 4;',
      }),
    );
  });

  it('keeps the moved field when its line is pressed again', async () => {
    await mount(screen());
    await press(must('Comment on new line 22'));
    await typeInto(editor(), 'Why this?');

    await reopen(
      withDiff(' const a = 1;', ' const a = 1;\n+const before = 0;'),
    );
    await press(must('Comment on new line 23'));
    expect(editor().value).toBe('Why this?');
    await press(must('Comment on new line 22'));
    expect(editor().value).toBe('');
  });

  it('sets a comment apart, with what it quoted, when its line has changed', async () => {
    await mount(screen());
    await press(must('Comment on new line 22'));
    await typeInto(editor(), 'Why this?');

    await reopen(screen({ changes: [FILE_A_EDITED, FILE_B] }));

    expect(editor().value).toBe('Why this?');
    expect(rowAbove(editor())).toBe('');
    const field = editor().closest('[data-slot="review-comment-editor"]')!;
    expect(field.textContent).toContain('Outdated');
    expect(field.textContent).toContain('const extra = 4;');
  });

  it('does not guess between two lines that say what a comment quoted', async () => {
    await mount(screen());
    await press(must('Comment on new line 22'));
    await typeInto(editor(), 'Why this?');

    await reopen(
      withDiff(
        '+const extra = 4;',
        '+const extra = 40;\n+const extra = 4;\n+const extra = 4;',
      ),
    );

    expect(rowAbove(editor())).toBe('');
    expect(text()).toContain('Outdated');
  });

  it('does not move a comment onto a copy of its line that took its old number', async () => {
    await mount(screen());
    await press(must('Comment on new line 22'));
    await typeInto(editor(), 'Why this?');

    await reopen(
      withDiff('+const extra = 4;', '+const extra = 4;\n+const extra = 4;'),
    );

    expect(rowAbove(editor())).toBe('');
    expect(text()).toContain('Outdated');
  });

  it('tells its line from a copy that stands among other lines', async () => {
    const add = vi.fn(async () => undefined);
    await mount(screen({ review: review({ add }) }));
    await press(must('Comment on new line 22'));
    await typeInto(editor(), 'Why this?');

    await reopen({
      ...withDiff(' const a = 1;', '+const extra = 4;\n const a = 1;'),
      review: review({ add }),
    });

    await press(must('Add to review'));
    expect(add).toHaveBeenCalledWith(
      expect.objectContaining({ startLine: 23, endLine: 23 }),
    );
  });

  it('does not take a copy for its line once that line is rewritten', async () => {
    await mount(screen());
    await press(must('Comment on new line 22'));
    await typeInto(editor(), 'Why this?');

    await reopen(
      screen({
        changes: [
          {
            ...FILE_A,
            diff: TS_BODY.replace(
              '+const extra = 4;',
              '+const extra = 40;',
            ).replace(' const a = 1;', '+const extra = 4;\n const a = 1;'),
          },
          FILE_B,
        ],
      }),
    );

    expect(rowAbove(editor())).toBe('');
    expect(text()).toContain('Outdated');
  });

  it('stays on its line among repeated blocks while the diff is the same', async () => {
    const block = '+open();\n+read();\n+check();\n+return;';
    const repeated = (): ScreenInput =>
      withDiff('+const extra = 4;', `${block}\n+log();\n${block}`);
    await mount(repeated());
    await press(must('Comment on new line 25'));
    await typeInto(editor(), 'Why here?');

    await reopen(repeated());

    expect(rowAbove(editor())).toContain('25');
    expect(text()).not.toContain('Outdated');
  });

  describe('the place inside a long file', () => {
    const scrolls = new WeakMap<Element, number>();
    // How far whatever loaded above the files has pushed them down.
    let pushed = 0;
    const feed = (): HTMLElement =>
      document.querySelector<HTMLElement>('[data-slot="review-feed"]')!;
    const rect = (top: number, height: number): DOMRect => ({
      top,
      bottom: top + height,
      height,
      left: 0,
      right: 0,
      width: 0,
      x: 0,
      y: top,
      toJSON: () => ({}),
    });

    beforeEach(() => {
      pushed = 0;
      vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => {
        queueMicrotask(() => run(0));
        return 1;
      });
      vi.stubGlobal('cancelAnimationFrame', () => undefined);
      Object.defineProperty(HTMLElement.prototype, 'scrollTop', {
        configurable: true,
        get(this: Element) {
          return scrolls.get(this) ?? 0;
        },
        set(this: Element, value: number) {
          scrolls.set(this, value);
        },
      });
      // Every line of code is 20px tall, the first 100px down the feed.
      vi.spyOn(
        HTMLElement.prototype,
        'getBoundingClientRect',
      ).mockImplementation(function (this: HTMLElement) {
        const rows = [...document.querySelectorAll('[data-review-line]')];
        const lineTop = (at: number): number =>
          100 + pushed + at * 20 - feed().scrollTop;
        const at = rows.indexOf(this);
        if (at !== -1) {
          return rect(lineTop(at), 20);
        }
        // A file's card starts just above its first line.
        const first = this.matches('[data-review-key]')
          ? this.querySelector('[data-review-line]')
          : null;
        return first === null
          ? rect(100, 400)
          : rect(lineTop(rows.indexOf(first)) - 10, 400);
      });
    });
    afterEach(() => {
      delete (HTMLElement.prototype as { scrollTop?: number }).scrollTop;
      vi.restoreAllMocks();
      vi.unstubAllGlobals();
    });

    const scrollTo = async (top: number): Promise<void> => {
      await act(async () => {
        feed().scrollTop = top;
        feed().dispatchEvent(new Event('scroll'));
        await Promise.resolve();
      });
    };

    it.each([
      ['a wide screen', false],
      ['a phone', true],
    ])('returns %s to the line being read', async (_client, narrow) => {
      stubViewport(narrow);
      await mount(screen());
      if (narrow) {
        await openOnPhone('a.ts');
      }
      await scrollTo(50);

      await reopen(screen());
      if (narrow) {
        await openOnPhone('a.ts');
      }

      expect(feed().scrollTop).toBe(50);
    });

    it('follows that line when lines are added above it', async () => {
      await mount(screen());
      await scrollTo(50);

      await reopen(
        withDiff(' const a = 1;', '+const before = 0;\n const a = 1;'),
      );

      expect(feed().scrollTop).toBe(70);
    });

    it('keeps the line in view while what loads above it grows, until the reader scrolls', async () => {
      const watched: { run: () => void; target: Element }[] = [];
      vi.stubGlobal(
        'ResizeObserver',
        class {
          constructor(private readonly run: () => void) {}
          observe(target: Element): void {
            watched.push({ run: this.run, target });
          }
          unobserve(): void {}
          disconnect(): void {
            for (let at = watched.length - 1; at >= 0; at -= 1) {
              if (watched[at]!.run === this.run) {
                watched.splice(at, 1);
              }
            }
          }
        },
      );
      await mount(screen());
      await scrollTo(50);
      await reopen(screen());
      const grow = async (): Promise<void> => {
        await act(async () => {
          for (const one of watched) {
            if (feed().lastElementChild === one.target) {
              one.run();
            }
          }
        });
      };

      pushed = 30;
      await grow();
      expect(feed().scrollTop).toBe(80);

      await act(async () => {
        feed().dispatchEvent(new Event('touchstart'));
      });
      pushed = 60;
      await grow();
      expect(feed().scrollTop).toBe(80);
    });

    it('stays at the top of the file once that line is gone', async () => {
      stubViewport(true);
      await mount(screen());
      await openOnPhone('a.ts');
      await scrollTo(50);

      await reopen(withDiff('+const b = 3;', '+const b = 30;'));
      await openOnPhone('a.ts');

      expect(feed().scrollTop).toBe(0);
    });
  });

  it('keeps the files on screen while the folder is read again', async () => {
    await mount(screen({ loading: true }));

    expect(text()).toContain('@@ -20,3 +20,4 @@');
    expect(text()).not.toContain('Reading the folder');
  });

  it('keeps one thread’s review apart from another’s', async () => {
    await mount(screen());
    await press(must('Comment on new line 21'));
    await typeInto(editor(), 'Only here');

    await reopen(screen({ threadId: 'run-2' }));

    expect(
      document.querySelector('textarea[aria-label="Review comment"]'),
    ).toBeNull();
  });
});

describe('ChangesReviewDialog — what a comment stands on', () => {
  const PR: PullRequestRef = {
    owner: 'acme',
    repo: 'web',
    number: 2,
    url: 'https://github.com/acme/web/pull/2',
  };
  const localPlan = (
    changes: GitChange[],
    ref: PullRequestRef = PR,
  ): ChangesPlan => ({
    roots: [
      {
        kind: 'pull-request',
        key: pullRequestRootKey(ref),
        result: { ref, pullRequest: infoTitled(ref, 'Local') },
        local: {
          folder: FOLDER,
          primary: true,
          changes,
          upstreamBase: null,
          pullRequest: {
            repository: 'acme/web',
            headRefName: `feat/${ref.number}`,
          },
        },
      },
    ],
    merged: [],
    pending: 0,
    omitted: 0,
    hasPullRequests: true,
  });
  const hostScreen = {
    host: { pullRequests: [{ ref: PR, title: 'Host' }], omitted: 0 },
  };
  const settle = async (): Promise<void> => {
    await act(async () => {
      await new Promise((resolve) => {
        setTimeout(resolve, 0);
      });
    });
  };
  const numbered = (count: number): string[] =>
    Array.from({ length: count }, (_, index) => `disk${index + 1}`);
  const diskReader = (disk: { lines: string[] }) =>
    vi.fn(async (request: ReadFileLinesRequest): Promise<FileLines> => ({
      lines: disk.lines.slice(request.from - 1, request.to),
      total: disk.lines.length,
      unavailableReason: null,
    }));
  const codeOf = (line: number): string =>
    must(`Comment on new line ${line}`).parentElement!.querySelector(
      '[data-slot="review-line-code"]',
    )!.textContent ?? '';
  const fields = (): string[] =>
    [
      ...document.querySelectorAll<HTMLTextAreaElement>(
        'textarea[aria-label="Review comment"]',
      ),
    ].map((field) => field.value);
  const send = async (): Promise<void> => {
    await press(sendHeader());
    await press(must('Send review'));
    await settle();
  };

  it('keeps the typed words when Shift-click widens the range', async () => {
    await mount(screen({ changes: [FILE_A] }));
    await press(must('Comment on new line 21'));
    await typeInto(editor(), 'These two lines are wrong');

    await press(must('Comment on new line 22'), { shiftKey: true });

    expect(fields()).toEqual(['These two lines are wrong']);
    expect(text()).toContain('Lines 21–22');
  });

  it('keeps a half-written comment open while another line is commented', async () => {
    const add = vi.fn(async () => undefined);
    await mount(screen({ changes: [FILE_A], review: review({ add }) }));
    await press(must('Comment on new line 20'));
    await typeInto(editor(), 'First thought');

    await press(must('Comment on new line 22'));
    expect(fields()).toEqual(['First thought', '']);
    const second = document.querySelectorAll<HTMLTextAreaElement>(
      'textarea[aria-label="Review comment"]',
    )[1]!;
    await typeInto(second, 'Second thought');
    await keyDown(second, { key: 'Enter', metaKey: true });
    await settle();

    expect(add).toHaveBeenCalledWith(
      expect.objectContaining({ startLine: 22, body: 'Second thought' }),
    );
    expect(fields()).toEqual(['First thought']);
  });

  it('closes an empty field when another line is picked', async () => {
    await mount(screen({ changes: [FILE_A] }));
    await press(must('Comment on new line 20'));
    await press(must('Comment on new line 22'));

    expect(fields()).toEqual(['']);
  });

  it('does not tell the agent a draft on an unchanged line around a hunk is outdated', async () => {
    const disk = { lines: numbered(40) };
    const ctl = review({
      comments: [comment({ startLine: 7, endLine: 7, quote: 'disk7' })],
    });
    await mount(
      screen({
        changes: [FILE_A],
        review: ctl,
        readFileLines: diskReader(disk),
      }),
    );
    await settle();
    expect(text()).not.toContain('Outdated');

    await send();
    expect(ctl.send).toHaveBeenLastCalledWith(null, {
      outdated: [],
      moved: [],
    });

    disk.lines[6] = 'rewritten';
    await send();
    expect(ctl.send).toHaveBeenLastCalledWith(null, {
      outdated: ['c1'],
      moved: [],
    });
  });

  it('never says outdated of a line a paired device cannot read, only of one the diff shows rewritten', async () => {
    const ctl = review({
      comments: [
        comment({ startLine: 7, endLine: 7, quote: 'disk7' }),
        comment({ id: 'c2', number: 2, quote: 'const b = 2.5;' }),
      ],
    });
    await mount(screen({ changes: [FILE_A], review: ctl }));
    const tagOf = (number: number): string =>
      document.querySelector(`[data-comment-number="${number}"]`)
        ?.textContent ?? '';

    expect(tagOf(1)).not.toContain('Outdated');
    expect(tagOf(1)).toContain('Outside the diff');
    expect(tagOf(1)).toContain('Line 7');
    expect(tagOf(1)).toContain('disk7');
    expect(tagOf(2)).toContain('Outdated');
    await send();
    expect(ctl.send).toHaveBeenLastCalledWith(null, {
      outdated: ['c2'],
      moved: [],
    });
  });

  it('does not take a file that could not be read for a rewritten one', async () => {
    const ctl = review({
      comments: [comment({ startLine: 7, endLine: 7, quote: 'disk7' })],
    });
    await mount(
      screen({
        changes: [FILE_A],
        review: ctl,
        readFileLines: vi.fn(async () => {
          throw new Error('the file could not be read');
        }),
      }),
    );
    await settle();

    expect(text()).not.toContain('Outdated');
    await send();
    expect(ctl.send).toHaveBeenLastCalledWith(null, {
      outdated: [],
      moved: [],
    });
  });

  it('still calls a line of a host’s diff outdated once a later push drops it', async () => {
    window.geniro.getPullRequestChanges = vi.fn(
      async (refs: readonly PullRequestRef[]) =>
        refs.map((ref) => ({
          ref,
          changes: [FILE_A],
          truncated: false,
          unavailableReason: null,
        })),
    );
    const ctl = review({
      comments: [
        comment({
          folder: `pull-request:${pullRequestKey(PR)}`,
          pullRequest: pullRequestKey(PR),
          startLine: 7,
          endLine: 7,
          quote: 'gone line',
        }),
      ],
    });
    await mount(screen({ ...hostScreen, review: ctl }));
    await settle();

    expect(text()).toContain('Outdated');
    await send();
    expect(ctl.send).toHaveBeenLastCalledWith(null, {
      outdated: ['c1'],
      moved: [],
    });
  });

  it('calls a comment neither gone nor outdated while its host could not be read', async () => {
    window.geniro.getPullRequestChanges = vi.fn(
      async (refs: readonly PullRequestRef[]) =>
        refs.map((ref) => ({
          ref,
          changes: [],
          truncated: false,
          unavailableReason: 'GitHub said: API rate limit exceeded',
        })),
    );
    const ctl = review({
      comments: [
        comment({
          folder: `pull-request:${pullRequestKey(PR)}`,
          body: 'On a host line',
        }),
      ],
    });
    await mount(screen({ ...hostScreen, review: ctl }));
    await settle();

    expect(text()).toContain('API rate limit exceeded');
    expect(text()).toContain('On a host line');
    expect(text()).not.toContain('No longer in this pull request');
    expect(text()).not.toContain('Outdated');
    await send();
    expect(ctl.send).not.toHaveBeenCalled();
    await press(must('Send anyway'));
    expect(ctl.send).toHaveBeenCalledWith(null, { outdated: [], moved: [] });
  });

  it('reads the lines shown around a hunk again when the file changes', async () => {
    const before = numbered(60);
    const disk = { lines: before };
    const add = vi.fn(async () => undefined);
    const props = screen({
      review: review({ add }),
      readFileLines: diskReader(disk),
      plan: localPlan([FILE_A]),
    });
    await mount(props);
    await settle();
    await press(must('Show 20 more lines below'));
    await settle();
    expect(codeOf(27)).toBe('disk27');

    disk.lines = [
      ...before.slice(0, 23),
      'n1',
      'n2',
      'n3',
      ...before.slice(23),
    ];
    const edited = change({
      ...FILE_A,
      diff: TS_BODY.replace('+20,4 @@', '+20,7 @@').replace(
        '+const extra = 4;',
        '+const extra = 4;\n+n1\n+n2\n+n3',
      ),
    });
    await update({ ...props, plan: localPlan([edited]) });
    await settle();
    expect(codeOf(27)).toBe('disk24');

    await press(must('Comment on new line 27'));
    await typeInto(editor(), 'wrong');
    await press(must('Add to review'));
    expect(add).toHaveBeenCalledWith(
      expect.objectContaining({ startLine: 27, quote: 'disk24' }),
    );
  });

  it('calls a comment outside the diff Outdated once its line is rewritten', async () => {
    const before = numbered(60);
    const disk = { lines: before };
    const props = screen({
      review: review({
        comments: [sent({ startLine: 40, endLine: 40, quote: 'disk40' })],
      }),
      readFileLines: diskReader(disk),
      plan: localPlan([FILE_A]),
    });
    await mount(props);
    await settle();
    expect(text()).not.toContain('Outdated');

    disk.lines = before.map((line, index) =>
      index === 39 ? 'renamed40' : line,
    );
    const edited = change({
      ...FILE_A,
      diff: `${TS_BODY}\n@@ -38,3 +39,3 @@\n disk39\n-disk40\n+renamed40\n disk41`,
    });
    await update({ ...props, plan: localPlan([edited]) });
    await settle();
    expect(text()).toContain('Outdated');
  });

  describe('a comment after the file changed', () => {
    const fileOf = (rows: readonly string[]): GitChange =>
      change({
        ...FILE_A,
        status: 'added',
        diff: [
          'diff --git a/src/a.ts b/src/a.ts',
          'new file mode 100644',
          'index 0000000..2222222',
          '--- /dev/null',
          '+++ b/src/a.ts',
          `@@ -0,0 +1,${rows.length} @@`,
          ...rows.map((row) => `+${row}`),
        ].join('\n'),
      });
    /** The comment the screen adds on `line` of `rows`, as the daemon keeps it. */
    const addedOn = async (
      rows: readonly string[],
      line: number,
    ): Promise<ReviewComment> => {
      const add = vi.fn(
        async (_input: Parameters<ReviewController['add']>[0]) => undefined,
      );
      await mount(screen({ changes: [fileOf(rows)], review: review({ add }) }));
      await press(must(`Comment on new line ${line}`));
      await typeInto(editor(), 'Why this?');
      await press(must('Add to review'));
      await unmount();
      return comment(add.mock.calls[0]![0]);
    };
    const panel = (): string =>
      document.querySelector('[data-slot="finish-review"]')!.textContent ?? '';
    const rowOf = (number: number): string =>
      document
        .querySelector(`[data-comment-number="${number}"]`)!
        .closest('[data-slot="review-line-extras"]')?.previousElementSibling
        ?.textContent ?? '';

    it('is shown, listed and sent under the number its line has now, never on the copy at its old one', async () => {
      const rows = [...numbered(19), 'total();', 'end1', 'end2', 'end3'];
      const now = [
        ...Array.from({ length: 19 }, (_, at) => `new${at}`),
        'total();',
        ...rows,
      ];
      const ctl = review({ comments: [await addedOn(rows, 20)] });

      await mount(screen({ changes: [fileOf(now)], review: ctl }));
      expect(rowOf(1)).toContain('40');
      expect(text()).not.toContain('Outdated');
      await press(sendHeader());
      await settle();
      expect(panel()).toContain('Line 40');
      await press(must('Send review'));
      await settle();

      expect(ctl.send).toHaveBeenLastCalledWith(null, {
        outdated: [],
        moved: [{ id: 'c1', startLine: 40 }],
      });
    });

    /** The half-written comment on screen before, as a version without `context` kept it. */
    const withoutContext = (): { key: string; stored: string } => {
      const key = Object.keys(localStorage).find((one) =>
        localStorage.getItem(one)!.includes('"copies"'),
      )!;
      const stored = localStorage
        .getItem(key)!
        .replace(
          /"context":\{.*?"diff":(\d+).*?"copies":"none"\}/,
          '"diff":$1',
        );
      expect(stored).not.toContain('"context"');
      return { key, stored };
    };

    it('made by an older version, is given what stands around it while it is on its line, and so never lands on a copy', async () => {
      const rows = ['one', 'two', 'total();', 'three', 'four'];
      const made = { ...(await addedOn(rows, 3)), context: null };
      const keepContexts = vi.fn(
        async (_contexts: Parameters<ReviewController['keepContexts']>[0]) =>
          undefined,
      );
      const shown = (changes: GitChange[], one: ReviewComment): ScreenInput =>
        screen({ changes, review: review({ comments: [one], keepContexts }) });

      await mount(shown([fileOf(rows)], made));
      await settle();
      expect(rowOf(1)).toContain('total();');
      const contexts = keepContexts.mock.calls[0]![0];

      const now = ['a', 'b', 'total();', 'c', ...rows];
      await update(shown([fileOf(now)], { ...made, ...contexts[0] }));
      expect(rowOf(1)).toContain('7');
      expect(text()).not.toContain('Outdated');
      expect(keepContexts).toHaveBeenCalledOnce();
    });

    it('made by an older version, is Outdated on the card, in the list and in the send when a copy took its number before the changes were first opened, and for good', async () => {
      const rows = ['one', 'two', 'total();', 'three', 'four'];
      const made = { ...(await addedOn(rows, 3)), context: null };
      const now = ['a', 'b', 'total();', 'c', ...rows];
      const keepContexts = vi.fn(
        async (_contexts: Parameters<ReviewController['keepContexts']>[0]) =>
          undefined,
      );
      const ctl = review({ comments: [made], keepContexts });

      await mount(screen({ changes: [fileOf(now)], review: ctl }));
      await settle();
      expect(rowOf(1)).toBe('');
      await press(sendHeader());
      await settle();
      expect(panel()).toContain('Line 3 · Outdated');
      await press(must('Send review'));
      await settle();
      expect(ctl.send).toHaveBeenLastCalledWith(null, {
        outdated: ['c1'],
        moved: [],
      });

      const kept = { ...made, ...keepContexts.mock.calls[0]![0][0] };
      await update(
        screen({
          changes: [fileOf(['a', 'b', 'total();', 'c'])],
          review: review({ comments: [kept] }),
        }),
      );
      await settle();
      expect(rowOf(1)).toBe('');
    });

    it('made by an older version, is Outdated when its copy is far outside the diff', async () => {
      const disk = { lines: numbered(450).with(419, 'const extra = 4;') };
      const line = comment({
        startLine: 22,
        endLine: 22,
        quote: 'const extra = 4;',
      });
      disk.lines[21] = line.quote;
      const ctl = review({ comments: [line] });
      const props = { review: ctl, plan: localPlan([FILE_A]) };

      await mount(screen({ ...props, readFileLines: diskReader(disk) }));
      await settle();
      expect(rowOf(1)).toBe('');
      expect(text()).toContain('Outdated');
      await unmount();

      disk.lines[419] = 'another();';
      await mount(screen({ ...props, readFileLines: diskReader(disk) }));
      await settle();
      expect(rowOf(1)).toContain('const extra = 4;');
      expect(text()).not.toContain('Outdated');
    });

    it('made by an older version, is given nothing in an archived thread, which takes no change', async () => {
      const rows = ['one();', 'total();', 'two();'];
      const ctl = review({
        comments: [{ ...(await addedOn(rows, 2)), context: null }],
      });

      await mount(
        screen({ changes: [fileOf(rows)], review: ctl, archived: true }),
      );
      await settle();

      expect(rowOf(1)).toContain('total();');
      expect(ctl.keepContexts).not.toHaveBeenCalled();
    });

    it('made by an older version, is Outdated and given nothing once its number holds another line', async () => {
      const rows = ['one();', 'total();', 'two();', 'total();', 'three();'];
      const ctl = review({
        comments: [{ ...(await addedOn(rows, 2)), context: null }],
      });

      await mount(
        screen({ changes: [fileOf(rows.toSpliced(1, 1))], review: ctl }),
      );
      await settle();

      expect(rowOf(1)).toBe('');
      expect(text()).toContain('Outdated');
      expect(ctl.keepContexts).not.toHaveBeenCalled();
    });

    it('left half-written by an older version, stays on its line while the file is the same, and leaves it for no copy', async () => {
      const rows = ['one', 'two', 'total();', 'three', 'four'];
      const copied = ['a', 'b', 'total();', 'c', ...rows];
      await mount(screen({ changes: [fileOf(rows)] }));
      await press(must('Comment on new line 3'));
      await typeInto(editor(), 'Half written');
      await unmount();
      const { key, stored } = withoutContext();
      localStorage.setItem(key, stored);

      await mount(screen({ changes: [fileOf(rows)] }));
      expect(editor().value).toBe('Half written');
      expect(text()).not.toContain('Outdated');
      expect(text()).toContain('Line 3');
      await unmount();
      await mount(screen({ changes: [fileOf(copied)] }));
      expect(text()).toContain('Line 7');
      await unmount();

      localStorage.setItem(key, stored);
      await mount(screen({ changes: [fileOf(copied)] }));
      expect(editor().value).toBe('Half written');
      expect(text()).toContain('Outdated');
      await unmount();
      await mount(screen({ changes: [fileOf(copied.slice(0, 4))] }));
      expect(text()).toContain('Outdated');
    });

    it('left half-written by an older version, is Outdated when its copy is far outside the diff', async () => {
      const line = 'const extra = 4;';
      const disk = { lines: numbered(450).with(21, line).with(419, line) };
      await mount(screen({ plan: localPlan([FILE_A]) }));
      await press(must('Comment on new line 22'));
      await typeInto(editor(), 'Half written');
      await unmount();
      const { key, stored } = withoutContext();
      localStorage.setItem(key, stored);

      await mount(
        screen({
          plan: localPlan([FILE_A]),
          readFileLines: diskReader(disk),
        }),
      );
      await settle();

      expect(editor().value).toBe('Half written');
      expect(text()).toContain('Outdated');
    });

    it('is Outdated on the card, in the list and in the send alike when only another section’s copy is left', async () => {
      const body = ['{', ...numbered(7), '}'];
      const rows = ['one', ...body, 'two', ...body];
      const ctl = review({ comments: [await addedOn(rows, 6)] });

      await mount(
        screen({ changes: [fileOf(['x', 'second', ...body])], review: ctl }),
      );
      expect(rowOf(1)).toBe('');
      expect(
        document.querySelector('[data-comment-number="1"]')?.textContent,
      ).toContain('Outdated');
      await press(sendHeader());
      await settle();
      expect(panel()).toContain('Line 6 · Outdated');
      await press(must('Send review'));
      await settle();

      expect(ctl.send).toHaveBeenLastCalledWith(null, {
        outdated: ['c1'],
        moved: [],
      });
    });
  });

  it('keeps the lines opened around a hunk beside a comment made on one of them', async () => {
    const add = vi.fn(async () => undefined);
    await mount(
      screen({
        review: review({ add }),
        readFileLines: diskReader({ lines: numbered(60) }),
        changes: [FILE_A],
      }),
    );
    await settle();
    await press(must('Show 20 more lines below'));
    await settle();
    await press(must('Comment on new line 30'));
    await typeInto(editor(), 'About an opened line');
    await press(must('Add to review'));

    expect(add).toHaveBeenCalledWith(
      expect.objectContaining({
        quote: 'disk30',
        context: expect.objectContaining({
          above: ['disk29', 'disk28', 'disk27'].map(hashText),
          below: ['disk31', 'disk32', 'disk33'].map(hashText),
        }),
      }),
    );
  });

  it('asks the file again when an edit is undone, so a comment outside the diff is Outdated no longer', async () => {
    const before = numbered(60);
    const disk = { lines: before };
    const props = screen({
      review: review({
        comments: [sent({ startLine: 40, endLine: 40, quote: 'disk40' })],
      }),
      readFileLines: diskReader(disk),
      plan: localPlan([FILE_A]),
    });
    await mount(props);
    await settle();
    disk.lines = before.with(39, 'renamed40');
    await update({ ...props, plan: localPlan([FILE_A_EDITED]) });
    await settle();
    expect(text()).toContain('Outdated');

    disk.lines = before;
    await update({ ...props, plan: localPlan([FILE_A]) });
    await settle();
    expect(text()).not.toContain('Outdated');
  });

  it('keeps a comment with its pull request once the folder is on another one', async () => {
    const add = vi.fn(async () => undefined);
    await mount(screen({ plan: localPlan([FILE_A]), review: review({ add }) }));
    await press(must('Comment on new line 21'));
    await typeInto(editor(), 'About 2');
    await press(must('Add to review'));
    expect(add).toHaveBeenCalledWith(
      expect.objectContaining({ folder: FOLDER, pullRequest: 'acme/web#2' }),
    );
    await unmount();

    const next: PullRequestRef = {
      ...PR,
      number: 3,
      url: 'https://github.com/acme/web/pull/3',
    };
    await mount(
      screen({
        plan: localPlan([FILE_A], next),
        review: review({
          comments: [
            comment({ pullRequest: 'acme/web#2', body: 'About 2' }),
            comment({
              id: 'c2',
              number: 2,
              pullRequest: 'acme/web#3',
              body: 'About 3',
            }),
          ],
        }),
      }),
    );
    const card = document.querySelector('[data-slot="review-file-card"]')!;
    expect(card.textContent).toContain('About 3');
    expect(card.textContent).not.toContain('About 2');
    expect(text()).toContain('About 2');
    expect(text()).not.toContain('Outdated');
  });

  describe('opened at a comment', () => {
    const scrolled: (string | null)[] = [];
    beforeEach(() => {
      scrolled.length = 0;
      Element.prototype.scrollIntoView = function (this: Element) {
        scrolled.push(this.getAttribute('data-comment-number'));
      };
    });
    afterEach(() => {
      Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
    });
    const onB = sent({
      number: 3,
      path: 'src/b.ts',
      startLine: 1,
      endLine: 1,
      quote: 'export const limit = 20;',
    });

    it('opens on a phone on the file of that comment', async () => {
      stubViewport(true);
      await mount(
        screen({ review: review({ comments: [onB] }), focusComment: 3 }),
      );
      await settle();
      expect(scrolled).toContain('3');
    });

    it('unfolds a file marked Viewed', async () => {
      const ctl = review({ comments: [onB] });
      await mount(screen({ review: ctl }));
      await press(must('Mark as viewed src/b.ts'));
      await unmount();

      await mount(screen({ review: ctl, focusComment: 3 }));
      await settle();
      expect(scrolled).toContain('3');
    });

    it('goes to it once the files arrive from the host, and only once', async () => {
      let answer: () => void = () => undefined;
      window.geniro.getPullRequestChanges = vi.fn(
        (refs: readonly PullRequestRef[]) =>
          new Promise<PullRequestChanges[]>((resolve) => {
            answer = () =>
              resolve(
                refs.map((ref) => ({
                  ref,
                  changes: [FILE_A],
                  truncated: false,
                  unavailableReason: null,
                })),
              );
          }),
      );
      const onHost = sent({
        number: 3,
        folder: `pull-request:${pullRequestKey(PR)}`,
      });
      const props = screen({
        ...hostScreen,
        review: review({ comments: [onHost] }),
        focusComment: 3,
      });
      await mount(props);
      expect(scrolled).not.toContain('3');
      await act(async () => answer());
      await settle();
      expect(scrolled.filter((number) => number === '3')).toHaveLength(1);

      await update({
        ...props,
        review: review({ comments: [{ ...onHost, agentReply: 'Done' }] }),
      });
      expect(scrolled.filter((number) => number === '3')).toHaveLength(1);
    });
  });

  it.each([false, true])(
    'says a failed read under the files, so no control above it moves (phone: %s)',
    async (narrow) => {
      stubViewport(narrow);
      await mount(screen({ review: review({ readError: 'fetch failed' }) }));

      const line = document.querySelector('[data-slot="failed-reads"]')!;
      const feed = document.querySelector(
        narrow
          ? '[data-slot="review-files-page"]'
          : '[data-slot="review-feed"]',
      )!;
      expect(
        feed.compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).not.toBe(0);
      expect(feed.contains(line)).toBe(false);
    },
  );

  it('says the comments could not be read again, over the last ones, with Retry', async () => {
    const retryRead = vi.fn();
    await mount(
      screen({
        changes: [FILE_A],
        review: review({
          comments: [comment({ body: 'Still here' })],
          readError: 'fetch failed',
          retryRead,
        }),
      }),
    );
    expect(text()).toContain('Still here');
    expect(text()).toContain('Could not read the comments — fetch failed');
    await press(must('Retry'));
    expect(retryRead).toHaveBeenCalledTimes(1);
  });
});
