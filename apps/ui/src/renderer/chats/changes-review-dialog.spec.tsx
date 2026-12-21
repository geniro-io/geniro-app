// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type {
  CommitEntry,
  CommitList,
  FileLines,
  GitChange,
  PullRequestCommits,
  PullRequestInfo,
  PullRequestRef,
  ReadFileLinesRequest,
} from '../../shared/contracts';
import { createPreloadStub } from '../__fixtures__/preload-stub';
import { afterPopstate } from '../__tests__/after-popstate';
import { mountRoots } from '../__tests__/mount-into-document';
import type * as buttonModule from '../components/ui/button';
import { PHONE_TOUCH_REACH_TALL_CLASS } from '../components/ui/touch-reach';
import { ChangesReviewDialog } from './changes-review-dialog';
import { fitName, splitName } from './review-tree-row';
import { ThreadUiMemoryContext } from './thread-ui-memory';
import {
  type ChangesPlan,
  changesPlanOf,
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
    changedFiles: null,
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
          answered: true,
          local: null,
        })),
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

const FILE_CUT_SHORT = change({
  path: 'src/long.ts',
  diff: [
    'diff --git a/src/long.ts b/src/long.ts',
    'index 7777777..8888888 100644',
    '--- a/src/long.ts',
    '+++ b/src/long.ts',
    '@@ -1,2 +1,2 @@',
    '-const x = 1;',
    '+const x = 2;',
    ' const y = 2;',
    '',
    '… 3 more lines — open the file to read the rest.',
  ].join('\n'),
  added: 1,
  removed: 1,
});

const FILE_UNTRACKED = change({
  path: 'notes/todo.md',
  status: 'untracked',
  diff: null,
});

function comment(over: Partial<ReviewComment> = {}): ReviewComment {
  return {
    id: 'c1',
    number: 1,
    folder: FOLDER,
    path: 'src/a.ts',
    side: 'new',
    startLine: 21,
    endLine: 21,
    quote: 'const b = 3;',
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
    add: vi.fn(async () => undefined),
    edit: vi.fn(async () => undefined),
    remove: vi.fn(async () => undefined),
    setStatus: vi.fn(async () => undefined),
    send: vi.fn(async () => undefined),
    sending: 'idle',
    cancelWaiting: vi.fn(),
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

beforeEach(() => {
  history.replaceState(null, '');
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

function moreLinesControls(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>('button')].filter(
    (el) =>
      /more lines/.test(el.textContent ?? '') ||
      /more lines/.test(el.getAttribute('aria-label') ?? ''),
  );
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

describe('ChangesReviewDialog — the screen', () => {
  it('wraps its header below the phone width, so the label never runs under the close button', async () => {
    await mount(screen());

    const label = [
      ...document.querySelectorAll('[data-slot="dialog-title"] span'),
    ].find((el) => el.textContent === 'since the thread started');
    const row = label?.parentElement?.className.split(' ') ?? [];
    expect(row).toContain('max-sm:flex-wrap');
    expect(row).not.toContain('flex-wrap');
  });

  it('reads the folder again when it opens and each time the window comes back into focus, and stops once closed', async () => {
    const onRefresh = vi.fn();
    await mount(screen({ onRefresh }));

    expect(onRefresh).toHaveBeenCalledTimes(1);
    await act(async () => {
      window.dispatchEvent(new Event('focus'));
    });
    expect(onRefresh).toHaveBeenCalledTimes(2);

    await unmount();
    window.dispatchEvent(new Event('focus'));
    expect(onRefresh).toHaveBeenCalledTimes(2);
  });

  it('wraps long code and long comments inside the card instead of scrolling it sideways', async () => {
    const long = 'word'.repeat(400);
    await mount(
      screen({
        changes: [FILE_A],
        review: review({
          comments: [
            sent({ body: long, agentReply: long, agentStatus: 'fixed' }),
          ],
        }),
      }),
    );

    const diff = document.querySelector('[data-slot="review-diff"]')!;
    expect(diff.querySelector('.min-w-max, .overflow-x-auto')).toBeNull();
    const code = [...diff.querySelectorAll('span')].find(
      (el) => el.textContent === 'const b = 3;' && el.children.length === 0,
    );
    expect(code?.closest('.whitespace-pre-wrap')).not.toBeNull();
    const texts = [...diff.querySelectorAll('p')].filter(
      (el) => el.textContent === long,
    );
    expect(texts).toHaveLength(2);
    for (const el of texts) {
      expect(el.className).toContain('break-words');
    }
  });

  it('opens as "Review changes" and lists every changed file, in the tree and as a card, with its +N −M', async () => {
    await mount(screen());

    expect(text()).toContain('Review changes');
    const tree = document.querySelector(
      'nav[aria-label="Changed files"]',
    )!.textContent;
    expect(tree).toContain('a.ts');
    expect(tree).toContain('b.ts');
    expect(text().match(/src\/a\.ts/g)!.length).toBeGreaterThanOrEqual(1);
    expect(text().match(/src\/b\.ts/g)!.length).toBeGreaterThanOrEqual(1);
    expect(text()).toContain('+2');
    expect(text()).toContain('−1');
  });

  it('closes on Escape', async () => {
    const onClose = vi.fn();
    await mount(screen({ onClose }));

    await afterPopstate(
      () =>
        void keyDown(document.activeElement ?? document.body, {
          key: 'Escape',
        }),
      'Escape',
    );

    expect(onClose).toHaveBeenCalled();
  });

  it('closes from the close button', async () => {
    const onClose = vi.fn();
    await mount(screen({ onClose }));

    await afterPopstate(() => void press(must('Close')), 'the ✕');

    expect(onClose).toHaveBeenCalled();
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

  it('names the thread a review goes to when the screen opened away from it', async () => {
    await mount(hostScreen({ threadName: 'Shelf — a fan-out' }));

    expect(document.body.textContent).toContain(
      'Comments stay in Geniro and go to the agent of “Shelf — a fan-out”.',
    );
    expect(document.body.textContent).not.toContain('this thread’s agent');
  });

  it('heads each pull request with its number and a link, lists its files, and says why they are read from the host', async () => {
    await mount(hostScreen());

    const dialog = document.body.textContent ?? '';
    expect(dialog).toContain('acme/web#2');
    expect(dialog).toContain('group/api!9');
    expect(dialog).toContain('GitLab did not list the files.');
    expect(dialog).toContain('src/host.ts');
    expect(dialog).toContain('img/pic.png');
    expect(dialog).toContain('GitHub sends no diff for this file');
    expect(dialog).toContain('More files changed than one read lists');
    expect(dialog).toContain(
      'They are read from GitHub. Comments stay in Geniro and go to this thread’s agent.',
    );
    expect(dialog).toContain('GitLab could not be read');
    expect(dialog).toContain('2+ files');
    expect(dialog).toContain('3 older ones are not shown.');
    expect(dialog).not.toContain('git could not read');
    expect(
      document.querySelector('a[href="https://github.com/acme/web/pull/2"]'),
    ).not.toBeNull();
    expect(hostRead.mock.calls).toEqual(
      HOST.pullRequests.map(({ ref }) => [[ref]]),
    );
  });

  it('reads each pull request on its own, so one still read waits in its own frame', async () => {
    let answerLate: () => void = () => undefined;
    hostRead.mockImplementation(async (refs) => {
      if (refs[0]!.kind === 'gitlab') {
        await new Promise<void>((resolve) => {
          answerLate = resolve;
        });
      }
      return refs.map((ref) => ({
        ref,
        changes: [change({ path: 'src/host.ts', added: 1, removed: 0 })],
        truncated: false,
        unavailableReason: null,
      }));
    });
    await mount(hostScreen());
    await act(async () => {
      await Promise.resolve();
    });

    const frame = (key: string): HTMLElement =>
      [
        ...document.querySelectorAll<HTMLElement>('[data-slot="review-group"]'),
      ].find((section) => section.getAttribute('data-group')?.endsWith(key))!;
    const late = frame('group/api!9');
    const early = frame('acme/web#2');
    expect(
      late.querySelector('[data-slot="review-group-body"]')?.textContent,
    ).toContain('Reading from GitLab…');
    expect(early.textContent).not.toContain('Reading from');
    expect(early.querySelector('[data-review-key]')).not.toBeNull();

    await act(async () => {
      answerLate();
      await Promise.resolve();
    });
    expect(document.body.textContent).not.toContain('Reading from');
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

    const viewed = document.querySelector<HTMLElement>(
      '[aria-label="Viewed src/host.ts"]',
    )!;
    await act(async () => {
      viewed.click();
    });
    expect(document.body.textContent).toContain('1 of 2 viewed');
  });

  it('marks a host comment outdated once its line is gone from the pull request', async () => {
    await mount(
      hostScreen({
        review: review({
          comments: [
            comment({
              folder: 'pull-request:acme/web#2',
              path: 'src/host.ts',
              side: 'new',
              startLine: 20,
              endLine: 20,
              quote: 'const a = 3;',
              body: 'Was 3',
            }),
          ],
        }),
      }),
    );
    await act(async () => {
      await Promise.resolve();
    });

    expect(document.body.textContent).toContain('Was 3');
    expect(document.body.textContent).toMatch(/outdated/i);
    expect(document.body.textContent).not.toContain('No longer changed');
  });

  it('reads the host again on the Refresh press', async () => {
    const onRefresh = vi.fn();
    await mount(hostScreen({ onRefresh }));

    await act(async () => {
      document
        .querySelector<HTMLButtonElement>('[aria-label="Refresh"]')!
        .click();
    });

    expect(hostRead).toHaveBeenCalledTimes(4);
    expect(onRefresh).toHaveBeenCalledTimes(2);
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

  it('says how many lines were left out of a body cut short', async () => {
    await mount(screen({ changes: [FILE_CUT_SHORT] }));

    expect(text()).toMatch(/3 more lines/);
  });

  it('says the contents of an untracked file with no body are not shown', async () => {
    await mount(screen({ changes: [FILE_UNTRACKED] }));

    expect(text()).toContain('notes/todo.md');
    expect(text()).toContain('new · not staged');
    expect(text()).toMatch(/not shown/i);
  });
});

describe('ChangesReviewDialog — Viewed', () => {
  it('folds a file once ticked Viewed, and counts it in the header', async () => {
    await mount(screen({ changes: [FILE_A, FILE_B] }));
    expect(text()).toContain('0 of 2 viewed');

    await press(must('Viewed src/a.ts'));

    expect(text()).toContain('1 of 2 viewed');
    expect(text()).not.toContain('@@ -20,3 +20,4 @@');
    expect(text()).toContain('@@ -1,2 +1,2 @@');
  });

  it('keeps the file header as tall as before on a phone and only stretches the tick’s press target', async () => {
    await mount(screen({ changes: [FILE_A] }));

    const names = must('Viewed src/a.ts').className.split(/\s+/);
    expect(names).toEqual(
      expect.arrayContaining(PHONE_TOUCH_REACH_TALL_CLASS.split(' ')),
    );
    expect(names).not.toContain('max-sm:min-h-touch');
  });

  it('unticks a file whose diff changed since it was viewed, and says so', async () => {
    await mount(screen({ changes: [FILE_A] }));
    await press(must('Viewed src/a.ts'));

    await update(screen({ changes: [FILE_A_EDITED] }));

    expect(text()).toContain('Changed since you viewed it');
    expect(must('Viewed src/a.ts').getAttribute('aria-checked')).toBe('false');
    expect(text()).toContain('@@ -20,3 +20,4 @@');
  });

  it('keeps the tick for the thread when the screen is closed and opened again', async () => {
    await mount(screen({ changes: [FILE_A, FILE_B] }));
    await press(must('Viewed src/a.ts'));
    await unmount();

    await mount(screen({ changes: [FILE_A, FILE_B] }));

    expect(text()).toContain('1 of 2 viewed');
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
      side: 'new',
      startLine: 21,
      endLine: 21,
      quote: 'const b = 3;',
      body: 'Extract this into a function.',
    });
  });

  it('adds the comment on Cmd+Enter or Ctrl+Enter', async () => {
    for (const modifier of [{ metaKey: true }, { ctrlKey: true }]) {
      const ctl = review();
      await mount(screen({ changes: [FILE_A], review: ctl }));
      await press(must('Comment on new line 21'));
      await typeInto(editor(), 'Keyboard add');

      await keyDown(editor(), { key: 'Enter', ...modifier });

      expect(ctl.add).toHaveBeenCalledWith(
        expect.objectContaining({ startLine: 21, body: 'Keyboard add' }),
      );
      await unmount();
    }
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
      side: 'new',
      startLine: 21,
      endLine: 22,
      quote: 'const b = 3;\nconst extra = 4;',
      body: 'Both lines',
    });
  });

  it('adds a whole-file comment with no lines and no quote', async () => {
    const ctl = review();
    await mount(screen({ changes: [FILE_A], review: ctl }));

    await press(must('Comment on src/a.ts'));
    await typeInto(editor(), 'Split this file in two.');
    await press(must('Add to review'));

    expect(ctl.add).toHaveBeenCalledWith({
      folder: FOLDER,
      path: 'src/a.ts',
      side: 'file',
      startLine: null,
      endLine: null,
      quote: '',
      body: 'Split this file in two.',
    });
  });

  it('shows a draft as Draft, and Delete removes it', async () => {
    const ctl = review({ comments: [comment()] });
    await mount(screen({ changes: [FILE_A], review: ctl }));

    expect(text()).toContain('Draft');
    await press(must('Delete'));

    expect(ctl.remove).toHaveBeenCalledWith('c1');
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

    expect(ctl.send).toHaveBeenCalledWith('Please check the sums', []);
  });

  it('sends with null when no note is given', async () => {
    const ctl = review({ comments: [comment()] });
    await mount(screen({ changes: [FILE_A], review: ctl }));

    await press(sendHeader());
    await press(must('Send review'));

    expect(ctl.send).toHaveBeenCalledWith(null, []);
  });

  it('disables Send review when there are no drafts', async () => {
    await mount(
      screen({ changes: [FILE_A], review: review({ comments: [] }) }),
    );

    expect(sendHeader().disabled).toBe(true);
  });

  it('says the review goes to this thread’s agent in Finish your review when it opened in the thread', async () => {
    const ctl = review({ comments: [comment()] });
    await mount(screen({ changes: [FILE_A], review: ctl }));

    await press(sendHeader());

    expect(
      document.querySelector('[data-slot="finish-review"]')?.textContent,
    ).toContain('One comment goes to this thread’s agent as one message.');
  });

  it('names the thread the review goes to in Finish your review', async () => {
    const ctl = review({ comments: [comment()] });
    await mount(
      screen({ changes: [FILE_A], review: ctl, threadName: 'Cache rebase' }),
    );

    await press(sendHeader());

    expect(
      document.querySelector('[data-slot="finish-review"]')?.textContent,
    ).toContain(
      'One comment goes to the agent of “Cache rebase” as one message.',
    );
  });

  it('finishes the review in the screen under its header, not in a dialog over it', async () => {
    const ctl = review({ comments: [comment()] });
    await mount(screen({ changes: [FILE_A], review: ctl }));

    await press(sendHeader());

    expect(document.querySelectorAll('[role="dialog"]')).toHaveLength(1);
    const panel = document.querySelector('[data-slot="finish-review"]');
    expect(panel?.getAttribute('aria-label')).toBe('Finish your review');
    expect(panel?.closest('[role="dialog"]')).not.toBeNull();
    expect(sendHeader().getAttribute('aria-expanded')).toBe('true');
    expect(document.activeElement?.getAttribute('aria-label')).toBe(
      'Review note',
    );
    expect(control('Expand Note for the review')).toBeNull();

    await press(sendHeader());
    expect(document.querySelector('[data-slot="finish-review"]')).toBeNull();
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

  it('sends the review with Cmd+Enter in the note', async () => {
    const ctl = review({ comments: [comment()] });
    await mount(screen({ changes: [FILE_A], review: ctl }));
    await press(sendHeader());
    const note = document.querySelector<HTMLTextAreaElement>(
      'textarea[aria-label="Review note"]',
    )!;
    await typeInto(note, 'All of them');

    await keyDown(note, { key: 'Enter', metaKey: true });

    expect(ctl.send).toHaveBeenCalledWith('All of them', []);
    expect(document.querySelector('[data-slot="finish-review"]')).toBeNull();
  });

  it('writes a line comment in the diff under its line, with no editor popup', async () => {
    await mount(screen({ changes: [FILE_A] }));

    await press(must('Comment on new line 21'));

    const field = editor();
    expect(field.closest('[data-slot="review-diff"]')).not.toBeNull();
    expect(document.querySelectorAll('[role="dialog"]')).toHaveLength(1);
    expect(
      [...document.querySelectorAll('button')].some((button) => {
        const label = button.getAttribute('aria-label') ?? '';
        return label.startsWith('Expand') && label !== 'Expand all';
      }),
    ).toBe(false);
    expect(
      must('Comment on new line 21').compareDocumentPosition(field) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      must('Comment on new line 22').compareDocumentPosition(field) &
        Node.DOCUMENT_POSITION_PRECEDING,
    ).toBeTruthy();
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

  it('Not fixed reopens an answered comment', async () => {
    const ctl = review({
      comments: [sent({ agentStatus: 'fixed', agentReply: 'Done.' })],
    });
    await mount(screen({ changes: [FILE_A], review: ctl }));

    await press(must('Not fixed'));

    expect(ctl.setStatus).toHaveBeenCalledWith('c1', 'sent');
  });

  it('shows Outdated and the original quote when the quoted line is gone', async () => {
    const ctl = review({
      comments: [
        sent({ quote: 'const gone = 1;', startLine: 30, endLine: 30 }),
      ],
    });
    await mount(screen({ changes: [FILE_A], review: ctl }));

    expect(text()).toContain('Outdated');
    expect(text()).toContain('const gone = 1;');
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

  it('labels the rows below with how many the file has left, not a full step', async () => {
    const readFileLines = vi.fn(async (): Promise<FileLines> => ({
      lines: ['const c = 5;'],
      total: 30,
      unavailableReason: null,
    }));
    await mount(screen({ changes: [FILE_A], readFileLines }));
    await act(async () => {
      await Promise.resolve();
    });

    expect(control('Show 7 more lines below')).not.toBeNull();
    expect(control('Show 20 more lines below')).toBeNull();
  });

  it('offers no way to show more lines without readFileLines', async () => {
    await mount(screen({ changes: [FILE_A] }));

    expect(moreLinesControls()).toHaveLength(0);
  });
});

describe('ChangesReviewDialog — a phone-width screen', () => {
  it('draws one file at a time, picked from Files, with Previous and Next', async () => {
    stubViewport(true);
    await mount(screen({ changes: [FILE_A, FILE_B] }));

    expect(
      document.querySelector('[data-slot="review-files-button"]'),
    ).not.toBeNull();
    expect(text()).toContain('@@ -20,3 +20,4 @@');
    expect(text()).not.toContain('@@ -1,2 +1,2 @@');

    await press(must('Next file'));
    expect(text()).toContain('@@ -1,2 +1,2 @@');
    expect(text()).not.toContain('@@ -20,3 +20,4 @@');

    await press(must('Previous file'));
    expect(text()).toContain('@@ -20,3 +20,4 @@');
  });

  it('still adds comments and sends the review', async () => {
    stubViewport(true);
    const ctl = review({ comments: [comment({ id: 'c1', number: 1 })] });
    await mount(screen({ changes: [FILE_A], review: ctl }));

    await press(must('Comment on new line 21'));
    await typeInto(editor(), 'Narrow comment');
    await press(must('Add to review'));
    expect(ctl.add).toHaveBeenCalledWith(
      expect.objectContaining({ startLine: 21, body: 'Narrow comment' }),
    );

    await press(sendHeader());
    await press(must('Send review'));
    expect(ctl.send).toHaveBeenCalledWith(null, []);
  });
});

describe('ChangesReviewDialog — what the list is measured against', () => {
  it('names the base it measured against and the ref it came from, not the start', async () => {
    await mount(
      screen({ upstreamBase: { sha: 'c'.repeat(40), ref: 'origin/master' } }),
    );

    expect(text()).toContain('Working tree against ' + 'c'.repeat(12));
    expect(text()).toContain('origin/master');
    expect(text()).toContain('This chat started at ' + 'a'.repeat(12));
    expect(text()).not.toContain('Working tree against ' + 'a'.repeat(12));
    expect(text()).not.toMatch(/pulled/i);
  });

  it('measures against the start when nothing newer is shared', async () => {
    await mount(screen({ upstreamBase: null }));

    expect(text()).toContain('Working tree against ' + 'a'.repeat(12));
  });

  it('says the checkout moved off the start, which outranks a shared base', async () => {
    await mount(
      screen({
        movedOffStart: true,
        upstreamBase: { sha: 'c'.repeat(40), ref: 'origin/main' },
      }),
    );

    expect(text()).toContain('moved off ' + 'a'.repeat(12));
    expect(text()).not.toContain('Working tree against ' + 'c'.repeat(12));
  });
});

describe('ChangesReviewDialog — the thread’s other work folders', () => {
  const WORKTREE = '/repo/.claude/worktrees/cw-1256-padding';
  const elsewhereFile = change({
    path: 'src/a.ts',
    diff: TS_BODY,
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
    expect(text()).toContain('0 of 2 viewed');
  });

  it('names the ref a worktree is measured against', async () => {
    await mount(
      screen({
        elsewhere: [
          {
            folder: WORKTREE,
            changes: [elsewhereFile],
            upstreamBase: { sha: 'd'.repeat(40), ref: 'origin/feature/stack' },
            baseSha: null,
          },
        ],
      }),
    );

    expect(text()).toContain('worked in, against origin/feature/stack');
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
    expect(text()).toContain('src/a.ts');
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
        lines: linesFrom(request.from, request.to, () => 'const kept = 1;'),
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
      expect.objectContaining({ path: 'src/a.ts', from: 30, to: 30 }),
    );
    expect(text()).toContain('Far below');
    expect(text()).not.toContain('Outdated');
  });

  it('keeps a range that starts above the hunk at its line, read from disk before the rows above are shown', async () => {
    const onDisk = (n: number): string =>
      ({
        20: 'const a = 1;',
        21: 'const b = 3;',
        22: 'const extra = 4;',
        23: 'const c = 5;',
      })[n] ?? 'const line' + n + ' = 0;';
    const readFileLines = vi.fn(
      async (request: ReadFileLinesRequest): Promise<FileLines> => ({
        lines: linesFrom(request.from, request.to, onDisk),
        total: 40,
        unavailableReason: null,
      }),
    );
    const ctl = review({
      comments: [
        comment({
          startLine: 18,
          endLine: 21,
          quote: [18, 19, 20, 21].map(onDisk).join('\n'),
          body: 'Across the hunk edge',
        }),
      ],
    });
    await mount(screen({ changes: [FILE_A], review: ctl, readFileLines }));
    await act(async () => {
      await Promise.resolve();
    });

    expect(text()).toContain('Across the hunk edge');
    expect(text()).not.toContain('Outdated');

    await press(must('Show 19 more lines above'));

    expect(text()).toContain('Across the hunk edge');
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
        answered: true,
        local: {
          folder: FOLDER,
          primary: true,
          changes: files,
          upstreamBase: null,
          pullRequest: { repository: 'acme/web', headRefName: 'feat/2' },
        },
      },
    ],
    omitted: 0,
    hasPullRequests: true,
  });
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

  it('folds and unfolds a pull request from its source line and the heading’s empty room, not from its link', async () => {
    await mount(screen({ plan: treePlan() }));

    const frame = () =>
      document.querySelector<HTMLElement>('[data-slot="review-group"]')!;
    const heading = () =>
      frame().querySelector<HTMLElement>('[data-slot="review-group-heading"]')!;
    const body = () => frame().querySelector('[data-slot="review-group-body"]');
    expect(body()).not.toBeNull();

    await press(heading().querySelector<HTMLElement>('p')!);
    expect(body()).toBeNull();
    expect(
      heading()
        .querySelector('button[aria-expanded]')!
        .getAttribute('aria-expanded'),
    ).toBe('false');

    await press(heading());
    expect(body()).not.toBeNull();

    const link = heading().querySelector<HTMLAnchorElement>('a[href]')!;
    link.addEventListener('click', (event) => event.preventDefault());
    await press(link);
    expect(body()).not.toBeNull();
    expect(heading().className).toContain('cursor-pointer');
  });

  it('roots the tree at the pull request, its files under their folders, and folds the pull request away on a press', async () => {
    await mount(screen({ plan: treePlan() }));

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
    expect(document.querySelector('[data-review-key]')).toBeNull();
  });

  it('folds a folder of the tree, leaving the others', async () => {
    await mount(screen({ plan: treePlan() }));

    await act(async () => {
      item('src')!.click();
    });

    expect(item('src')?.getAttribute('aria-expanded')).toBe('false');
    expect(item('a.ts')).toBeUndefined();
    expect(item('guide.md')).not.toBeUndefined();
  });

  it('keeps what was folded when the screen is opened again', async () => {
    await mount(screen({ plan: treePlan() }));
    await act(async () => {
      item('src')!.click();
    });
    await unmount();

    await mount(screen({ plan: treePlan() }));

    expect(item('src')?.getAttribute('aria-expanded')).toBe('false');
    expect(item('a.ts')).toBeUndefined();
  });

  it('shows a filter’s match inside a folded folder without unfolding it for good', async () => {
    await mount(screen({ plan: treePlan() }));
    await act(async () => {
      item('src')!.click();
    });
    const filter = document.querySelector<HTMLInputElement>(
      'input[aria-label="Filter files"]',
    )!;

    await typeIntoFilter(filter, 'b.ts');
    expect(item('b.ts')).not.toBeUndefined();
    expect(item('guide.md')).toBeUndefined();

    await typeIntoFilter(filter, '');
    expect(item('src')?.getAttribute('aria-expanded')).toBe('false');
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
      await mount(screen({ plan: treePlan() }));

      await press(must('Viewed src/a.ts'));
      expect(marks('a.ts').viewed).toBe(true);
      expect(marks('src').viewed).toBe(false);
      expect(marks('#2').viewed).toBe(false);

      await press(must('Viewed src/b.ts'));
      expect(marks('src').viewed).toBe(true);
      expect(marks('#2').viewed).toBe(false);

      await press(must('Viewed docs/guide.md'));
      expect(marks('#2').viewed).toBe(true);
    });

    it('counts a file’s comments, tells the ones not sent, and sums them on a folded folder and pull request', async () => {
      await mount(
        screen({
          plan: treePlan(),
          review: review({
            comments: [
              comment({ id: 'c1', number: 1, path: 'src/a.ts' }),
              sent({ id: 'c2', number: 2, path: 'src/a.ts' }),
              sent({ id: 'c3', number: 3, path: 'src/b.ts' }),
              sent({
                id: 'c4',
                number: 4,
                path: 'src/b.ts',
                status: 'resolved',
              }),
            ],
          }),
        }),
      );

      expect(marks('a.ts').comments).toBe('2 comments, 1 not sent');
      expect(marks('b.ts').comments).toBe('1 comment');
      expect(marks('guide.md').comments).toBeNull();

      await act(async () => {
        item('src')!.click();
      });
      expect(marks('src').comments).toBe('3 comments, 1 not sent');

      await act(async () => {
        item('#2')!.click();
      });
      expect(marks('#2').comments).toBe('3 comments, 1 not sent');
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
                answered: true,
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
          key.includes(`${path}\0`),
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

    it('keeps the file pressed in the tree marked until the reader scrolls the feed', async () => {
      await mount(screen({ plan: treePlan() }));

      await act(async () => {
        item('a.ts')!.click();
      });
      laidOut({ 'docs/guide.md': -800, 'src/a.ts': -300, 'src/b.ts': 120 });
      await scroll();
      expect(current()).toEqual([expect.stringContaining('a.ts')]);

      await act(async () => {
        feed().dispatchEvent(new Event('wheel'));
      });
      await scroll();
      expect(current()).toEqual([expect.stringContaining('b.ts')]);
    });

    it('marks the folded folder that holds the file, and leaves it folded', async () => {
      await mount(screen({ plan: treePlan() }));
      laidOut({ 'docs/guide.md': -800, 'src/a.ts': -300, 'src/b.ts': 120 });
      await scroll();

      await act(async () => {
        item('src')!.click();
      });

      expect(item('src')?.getAttribute('aria-expanded')).toBe('false');
      expect(current()).toEqual([expect.stringContaining('src')]);
    });

    it('keeps the mark on a file the filter still shows', async () => {
      await mount(screen({ plan: treePlan() }));
      laidOut({ 'docs/guide.md': -800, 'src/a.ts': -300, 'src/b.ts': 120 });
      await scroll();

      await typeIntoFilter(
        document.querySelector<HTMLInputElement>(
          'input[aria-label="Filter files"]',
        )!,
        'b.ts',
      );

      expect(current()).toEqual([expect.stringContaining('b.ts')]);
    });

    it('tells apart one path in two pull requests', async () => {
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
                answered: true,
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
        }),
      );
      const cards = [
        ...document.querySelectorAll<HTMLElement>('[data-review-key]'),
      ];
      expect(cards).toHaveLength(2);
      feed().getBoundingClientRect = () => ({ top: 100 }) as DOMRect;
      cards[0]!.getBoundingClientRect = () => ({ top: -400 }) as DOMRect;
      cards[1]!.getBoundingClientRect = () => ({ top: 110 }) as DOMRect;
      await scroll();

      const marked = items().filter(
        (one) => one.getAttribute('aria-current') === 'true',
      );
      expect(marked).toHaveLength(1);
      expect(marked[0]!.getAttribute('data-tree-id')).toContain('/work/other');
    });
  });

  it('walks the tree with the arrow keys, folds with Left, unfolds with Right and opens a file with Enter', async () => {
    await mount(screen({ plan: treePlan() }));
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
    expect(scrolled.mock.contexts.at(-1)).toBe(
      [...document.querySelectorAll('[data-review-key]')].find((element) =>
        element.textContent?.includes('docs/guide.md'),
      ),
    );
  });

  it('names a merge request by its ! number and as a merge request', async () => {
    const mergeRequest: PullRequestRef = {
      owner: 'group',
      repo: 'api',
      number: 9,
      url: 'https://gitlab.example.com/group/api/-/merge_requests/9',
      kind: 'gitlab',
      host: 'gitlab.example.com',
      path: 'group/api',
    };
    vi.stubGlobal('geniro', {
      listCommits,
      getPullRequestChanges: vi.fn(async (refs: readonly PullRequestRef[]) =>
        refs.map((ref) => ({
          ref,
          changes: [FILE_A],
          truncated: false,
          unavailableReason: null,
        })),
      ),
    });
    try {
      await mount(
        screen({
          host: {
            pullRequests: [{ ref: mergeRequest, title: 'Fix' }],
            omitted: 0,
          },
        }),
      );
      await act(async () => {
        await Promise.resolve();
      });

      expect(item('!9')).not.toBeUndefined();
      expect(document.body.textContent).toContain('in 1 merge request');
      expect(document.body.textContent).toContain('From GitLab');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('lists the cards on the right in the tree’s order, folders before files', async () => {
    const readme = change({
      path: 'README.md',
      diff: '@@ -1 +1 @@\n-old\n+new',
      added: 1,
      removed: 1,
    });
    await mount(screen({ plan: treePlan([readme, FILE_B, FILE_A, DOC]) }));

    const cards = [
      ...document.querySelectorAll<HTMLElement>('[data-review-key]'),
    ].map((card) => card.getAttribute('data-review-key')!.split('\0')[1]);
    const tree = items()
      .filter((row) => row.getAttribute('aria-expanded') === null)
      .map((row) => row.getAttribute('title'));

    expect(cards).toEqual([
      'docs/guide.md',
      'src/a.ts',
      'src/b.ts',
      'README.md',
    ]);
    expect(tree).toEqual(cards);
  });

  it('marks a merge request the host gave nothing about with a glyph, and draws no fold for a root with no files', async () => {
    const mergeRequest: PullRequestRef = {
      owner: 'group',
      repo: 'api',
      number: 9,
      url: 'https://gitlab.example.com/group/api/-/merge_requests/9',
      kind: 'gitlab',
      host: 'gitlab.example.com',
      path: 'group/api',
    };
    vi.stubGlobal('geniro', {
      listCommits,
      getPullRequestChanges: vi.fn(async (refs: readonly PullRequestRef[]) =>
        refs.map((ref) => ({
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
        })),
      ),
    });
    try {
      await mount(
        screen({
          host: {
            pullRequests: [{ ref: mergeRequest, title: null }],
            omitted: 0,
          },
        }),
      );
      await act(async () => {
        await Promise.resolve();
      });

      const root = item('!9')!;
      expect(root.querySelector('svg.lucide-git-pull-request')).not.toBeNull();
      expect(root.getAttribute('aria-expanded')).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('says the count is a floor and which host could not be read, and names the folder beside the pull requests', async () => {
    const mergeRequest: PullRequestRef = {
      owner: 'group',
      repo: 'api',
      number: 9,
      url: 'https://gitlab.example.com/group/api/-/merge_requests/9',
      kind: 'gitlab',
      host: 'gitlab.example.com',
      path: 'group/api',
    };
    vi.stubGlobal('geniro', {
      listCommits,
      getPullRequestChanges: vi.fn(async (refs: readonly PullRequestRef[]) =>
        refs.map((ref) => ({
          ref,
          changes: [],
          truncated: false,
          unavailableReason: 'GitLab did not list the files.',
        })),
      ),
    });
    const plan = treePlan();
    try {
      await mount(
        screen({
          plan: {
            ...plan,
            roots: [
              {
                kind: 'pull-request',
                key: pullRequestRootKey(mergeRequest),
                result: { ref: mergeRequest, pullRequest: null },
                answered: true,
                local: null,
              },
              ...plan.roots,
              {
                kind: 'folder',
                key: 'folder:/work/other',
                reading: {
                  folder: '/work/other',
                  primary: true,
                  changes: [change({ path: 'stray.ts', added: 1, removed: 0 })],
                  upstreamBase: null,
                  pullRequest: null,
                },
              },
            ],
          },
        }),
      );
      await act(async () => {
        await Promise.resolve();
      });

      const body = document.body.textContent ?? '';
      expect(body).toContain('4+ files');
      expect(body).toContain('in 2 pull requests and the thread’s folder');
      expect(body).toContain('GitLab could not be read');
      expect(body).not.toContain('read from GitLab');
      const scope = document.querySelector('[data-slot="review-scope"]')!;
      expect(scope.textContent).toBe(
        'in 2 pull requests and the thread’s folder',
      );
      expect(scope.classList).toContain('max-sm:shrink');
      expect(scope.classList).toContain('max-sm:min-w-0');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('folds a pull request from its heading on a phone, which names its state', async () => {
    stubViewport(true);
    await mount(screen({ plan: treePlan() }));

    const heading = document.querySelector<HTMLButtonElement>(
      '[data-slot="review-group-heading"] button[aria-expanded]',
    )!;
    expect(heading.getAttribute('aria-expanded')).toBe('true');
    expect(heading.textContent).toContain('merged');
    expect(document.querySelector('[data-review-key]')).not.toBeNull();

    await act(async () => {
      heading.click();
    });

    expect(heading.getAttribute('aria-expanded')).toBe('false');
    expect(document.querySelector('[data-review-key]')).toBeNull();
  });

  it('draws Collapse all and Expand all as icons beside the viewed count, each reaching a touch height on a phone', async () => {
    await mount(screen({ plan: treePlan() }));

    const summary = document.querySelector<HTMLElement>(
      '[data-slot="review-nav-summary"]',
    )!;
    expect(summary.textContent).toContain('viewed');
    for (const label of ['Collapse all', 'Expand all']) {
      const button = summary.querySelector<HTMLButtonElement>(
        `button[aria-label="${label}"]`,
      )!;
      expect(button.textContent).toBe('');
      expect(button.querySelector('svg')).not.toBeNull();
      expect(button.title.startsWith(label)).toBe(true);
      expect(button.className).toContain('max-sm:after:h-touch');
      expect(button.className).toContain('max-sm:after:min-w-touch');
    }
  });

  it('opens the same tree in a sheet from Files on a phone, and a pick shows that file', async () => {
    stubViewport(true);
    await mount(screen({ plan: treePlan() }));

    await act(async () => {
      document
        .querySelector<HTMLButtonElement>('[data-slot="review-files-button"]')!
        .click();
    });
    expect(item('#2')?.getAttribute('aria-expanded')).toBe('true');

    await act(async () => {
      item('guide.md')!.click();
    });

    expect(text()).toContain('new guide');
    expect(text()).not.toContain('const b = 3;');
  });
});

describe('ChangesReviewDialog — the file filter', () => {
  it('leaves the dialog buttons alone while the filter is typed, and narrows the list to the match', async () => {
    await mount(screen());
    const filter = document.querySelector<HTMLInputElement>(
      'input[aria-label="Filter files"]',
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

describe('ChangesReviewDialog — the review note', () => {
  it('leaves the dialog buttons alone while the review note is typed, and keeps the whole note', async () => {
    const ctl = review({ comments: [comment()] });
    await mount(screen({ changes: [FILE_A], review: ctl }));
    await press(sendHeader());
    const note = document.querySelector<HTMLTextAreaElement>(
      'textarea[aria-label="Review note"]',
    )!;
    await typeInto(note, 'a');
    const before = renderCounts.buttons;

    await typeInto(note, 'ab');
    await typeInto(note, 'abc');

    expect(renderCounts.buttons).toBe(before);
    expect(note.value).toBe('abc');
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

  it('stops at its bounds', async () => {
    await mount(screen({ changes: [FILE_A] }));

    await keyDown(handle(), { key: 'Home' });
    expect(pane()!.style.width).toBe('200px');
    await keyDown(handle(), { key: 'End' });
    expect(pane()!.style.width).toBe('520px');
  });

  it('has no handle on a phone, where the files open in a sheet', async () => {
    stubViewport(true);
    await mount(screen({ changes: [FILE_A] }));

    expect(pane()).toBeNull();
    expect(
      document.querySelector('[aria-label="Resize the file list"]'),
    ).toBeNull();
  });
});

describe('ChangesReviewDialog — one frame per pull request', () => {
  it('draws a folded file card with no divider under its header, so no line doubles its border', async () => {
    await mount(screen({ changes: [FILE_A] }));
    const header = (): HTMLElement =>
      document.querySelector<HTMLElement>(
        '[data-slot="review-file-card"] header',
      )!;
    expect(header().classList).toContain('border-b');

    await press(must('Fold src/a.ts'));

    expect(header().classList).not.toContain('border-b');
  });

  it('frames each pull request once, the feed itself unbordered, its divider only between heading and files', async () => {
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
              answered: true,
              local: {
                folder: FOLDER,
                primary: true,
                changes: [FILE_A],
                upstreamBase: null,
                pullRequest: { repository: 'acme/web', headRefName: 'feat/2' },
              },
            },
          ],
          omitted: 0,
          hasPullRequests: true,
        },
      }),
    );

    const frame = document.querySelector<HTMLElement>(
      '[data-slot="review-group"]',
    )!;
    expect(frame.classList).toContain('border');
    expect(
      frame.querySelector('[data-slot="review-group-heading"]')!.classList,
    ).toContain('border-b');
    expect(
      frame.querySelector('[data-slot="review-group-body"] [data-review-key]'),
    ).not.toBeNull();
    const list = frame.parentElement!.parentElement!;
    expect(list.classList).toContain('border-0');

    await act(async () => {
      frame
        .querySelector<HTMLButtonElement>(
          '[data-slot="review-group-heading"] button[aria-expanded]',
        )!
        .click();
    });
    expect(
      frame.querySelector('[data-slot="review-group-heading"]')!.classList,
    ).not.toContain('border-b');
    expect(frame.querySelector('[data-slot="review-group-body"]')).toBeNull();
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
      answered: true,
      local: null,
    })),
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

  it('shows on a phone why a pull request with no files was not read, and goes to it from the Files sheet', async () => {
    stubViewport(true);
    await mount(screen({ plan: hostPlan }));
    await settle();

    const unread = frameOf('group/api!9');
    expect(unread).not.toBeUndefined();
    expect(unread!.textContent).toMatch(/glab/);
    expect(
      frameOf('acme/web#2')?.querySelector('[data-review-key]'),
    ).not.toBeNull();

    await press(
      document.querySelector<HTMLElement>('[data-slot="review-files-button"]')!,
    );
    const root = [
      ...document.querySelectorAll<HTMLElement>('[role="treeitem"]'),
    ].find((one) => one.textContent?.includes('!9'))!;
    await act(async () => {
      root.click();
    });

    expect(
      document
        .querySelector('[data-slot="review-files-button"]')
        ?.getAttribute('aria-expanded'),
    ).toBe('false');
    expect(scrolled.mock.contexts).toContain(frameOf('group/api!9'));
  });

  it('puts a plus button on each commentable line that shows on hover or focus and opens the comment there', async () => {
    const ctl = review();
    await mount(screen({ changes: [FILE_A], review: ctl }));

    const plus = document.querySelector<HTMLButtonElement>(
      '[data-slot="review-line-add"][aria-label="Add a comment on new line 21"]',
    )!;
    expect(plus).not.toBeNull();
    expect(plus.classList).toContain('opacity-0');
    expect(plus.classList).toContain('group-hover/line:opacity-100');
    expect(plus.classList).toContain('group-focus-within/line:opacity-100');
    expect(plus.title).toContain('Shift');
    expect(
      document.querySelector('[aria-label="Comment on new line 21"]'),
    ).not.toBeNull();

    await press(plus);
    await typeInto(editor(), 'From the plus');
    await press(must('Add to review'));
    expect(ctl.add).toHaveBeenCalledWith(
      expect.objectContaining({
        side: 'new',
        startLine: 21,
        body: 'From the plus',
      }),
    );
  });

  it('shows the plus of a line touched on a touch screen', async () => {
    await mount(screen({ changes: [FILE_A] }));
    const plus = (): HTMLElement =>
      document.querySelector<HTMLElement>(
        '[aria-label="Add a comment on new line 21"]',
      )!;
    const row = plus().closest<HTMLElement>('.group\\/line')!;

    await act(async () => {
      row.dispatchEvent(
        new PointerEvent('pointerdown', {
          bubbles: true,
          pointerType: 'touch',
        }),
      );
    });

    expect(plus().classList).toContain('opacity-100');
  });

  it('stands a row’s marks before its name, and only on a row that has one', async () => {
    await mount(
      screen({
        changes: [FILE_A, FILE_B],
        review: review({ comments: [comment()] }),
      }),
    );

    const rows = [
      ...document.querySelectorAll<HTMLElement>('[role="treeitem"]'),
    ].filter((row) => row.getAttribute('aria-level') === '2');
    expect(rows.map((row) => row.title)).toEqual(['src/a.ts', 'src/b.ts']);
    const marks = rows[0]!.querySelector<HTMLElement>(
      '[data-slot="tree-marks"]',
    )!;
    const line = rows[0]!.querySelector<HTMLElement>(
      '[data-slot="tree-line"]',
    )!;
    expect(
      marks.compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(rows[1]!.querySelector('[data-slot="tree-marks"]')).toBeNull();
  });

  it('opens no comment editor in an archived thread and says why', async () => {
    await mount(screen({ changes: [FILE_A], archived: true }));

    expect(document.querySelector('[aria-label^="Comment on"]')).toBeNull();
    expect(document.querySelector('[data-slot="review-line-add"]')).toBeNull();
    expect(text()).toContain('This chat is archived — unarchive it to comment');
  });

  it('names the pull request of each draft when finishing the review', async () => {
    const ctl = review({
      comments: [
        comment({
          folder: 'pull-request:acme/web#2',
          path: 'src/host.ts',
          startLine: 20,
          endLine: 20,
          quote: 'const a = 2;',
        }),
      ],
    });
    await mount(screen({ plan: hostPlan, review: ctl }));
    await settle();

    await press(sendHeader());

    expect(
      document.querySelector('[data-slot="finish-review"]')?.textContent,
    ).toContain('#1 · acme/web#2 · src/host.ts · Line 20');
  });

  it('tells the send which drafts are outdated', async () => {
    const ctl = review({
      comments: [
        comment({ id: 'kept' }),
        comment({
          id: 'old',
          number: 2,
          startLine: 40,
          endLine: 40,
          quote: 'gone();',
        }),
      ],
    });
    await mount(screen({ changes: [FILE_A], review: ctl }));

    await press(sendHeader());
    await press(must('Send review'));

    expect(ctl.send).toHaveBeenCalledWith(null, ['old']);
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
        answered: true,
        local: {
          folder: FOLDER,
          primary: true,
          changes: [FILE_A],
          upstreamBase: null,
          pullRequest: { repository: 'acme/web', headRefName: 'feat/2' },
        },
      },
    ],
    omitted: 0,
    hasPullRequests: true,
  });

  it('rings the focused line number with the shared focus outline', async () => {
    await mount(screen({ changes: [FILE_A] }));

    const number = document.querySelector<HTMLElement>(
      '[aria-label="Comment on new line 21"]',
    )!;
    expect(number.classList).toContain('focus-outline-inset');
    expect(number.classList).not.toContain('focus-visible:outline-none');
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

describe('ChangesReviewDialog — the diff gutter, the file header and the tree, as GitHub draws them', () => {
  const BIG = change({
    path: 'src/big.ts',
    diff: [
      'diff --git a/src/big.ts b/src/big.ts',
      '--- a/src/big.ts',
      '+++ b/src/big.ts',
      '@@ -11003,3 +11003,4 @@',
      ' const one = 1;',
      '+const two = 2;',
      ' const three = 3;',
      ' const four = 4;',
    ].join('\n'),
    added: 1,
    removed: 0,
  });
  const ADDED = change({
    path: 'src/new.ts',
    status: 'added',
    diff: [
      'diff --git a/src/new.ts b/src/new.ts',
      'new file mode 100644',
      '--- /dev/null',
      '+++ b/src/new.ts',
      '@@ -0,0 +1,2 @@',
      '+export const a = 1;',
      '+export const b = 2;',
    ].join('\n'),
    added: 2,
    removed: 0,
  });

  const rowsOf = (path: string): HTMLElement[] => [
    ...document.querySelectorAll<HTMLElement>(
      `[data-path="${path}"] [data-slot="review-diff-rows"] > .group\\/line`,
    ),
  ];

  it('sizes the number columns to the file’s longest number and never wraps one', async () => {
    await mount(screen({ changes: [BIG] }));

    const rows = rowsOf('src/big.ts');
    expect(rows).toHaveLength(4);
    const gutter = document
      .querySelector<HTMLElement>(
        '[data-path="src/big.ts"] [data-slot="review-diff-rows"]',
      )!
      .style.getPropertyValue('--review-gutter');
    expect(gutter).toBe(
      'calc(5ch + 16px) calc(5ch + 16px) 1.25rem minmax(0,1fr)',
    );
    for (const row of rows) {
      expect(row.className).toContain('grid-cols-(--review-gutter)');
      const numbers = [...row.children]
        .slice(0, 2)
        .filter((cell) => cell.textContent !== '');
      for (const cell of numbers) {
        expect(cell.className).toContain('whitespace-nowrap');
        expect(cell.className).toContain('tabular-nums');
      }
    }
    expect(rows[1]!.children[1]!.textContent).toBe('11004');
  });

  it('draws the old and the new number at the row’s own size, a line’s button included', async () => {
    await mount(screen({ changes: [BIG] }));

    const button = must('Comment on new line 11003');
    expect(button.className).toContain('text-[length:inherit]');
    expect(button.className).toContain('leading-[inherit]');
    expect(button.className).toContain('font-normal');
  });

  it('gives an added file one number column, as GitHub does', async () => {
    await mount(screen({ changes: [ADDED, FILE_B] }));

    const gutter = document
      .querySelector<HTMLElement>(
        '[data-path="src/new.ts"] [data-slot="review-diff-rows"]',
      )!
      .style.getPropertyValue('--review-gutter');
    expect(gutter).toBe('calc(2ch + 16px) 1.25rem minmax(0,1fr)');
    for (const row of rowsOf('src/new.ts')) {
      expect(row.children).toHaveLength(3);
    }
    for (const row of rowsOf('src/b.ts')) {
      expect(row.children).toHaveLength(4);
    }
  });

  it('stands a line’s + at the number column’s edge, over the sign, on a row of any kind', async () => {
    await mount(screen({ changes: [BIG] }));

    const adds = [
      ...document.querySelectorAll<HTMLElement>(
        '[data-slot="review-line-add"]',
      ),
    ];
    expect(adds).toHaveLength(4);
    for (const add of adds) {
      const cell = add.parentElement!;
      const row = cell.parentElement!;
      expect([...row.children].indexOf(cell)).toBe(2);
      expect(add.className).toContain('absolute');
      expect(add.className).toContain('-left-[6px]');
      expect(add.className).toContain('bg-info');
    }
  });

  it('marks a file’s comments in its header with a glyph and a count apart from the comment button, and keeps it on a folded card', async () => {
    const ctl = review({
      comments: [
        comment(),
        sent({ id: 'c2', number: 2, startLine: 20, endLine: 20 }),
      ],
    });
    await mount(screen({ changes: [FILE_A], review: ctl }));

    const card = document.querySelector<HTMLElement>(
      '[data-slot="review-file-card"][data-path="src/a.ts"]',
    )!;
    const header = () => card.querySelector('header')!;
    const mark = () =>
      header().querySelector<HTMLElement>('[data-slot="review-comments-mark"]');
    expect(mark()?.getAttribute('aria-label')).toBe('2 comments, 1 not sent');
    expect(mark()?.textContent).toBe('2');
    expect(mark()?.className).toContain('text-attention');
    expect(header().textContent).not.toContain('2 comments');

    await press(must('Fold src/a.ts'));

    expect(mark()?.getAttribute('aria-label')).toBe('2 comments, 1 not sent');
  });

  it('draws a sent-only file’s comment mark in the success hue, the same mark the tree draws', async () => {
    const ctl = review({ comments: [sent()] });
    await mount(screen({ changes: [FILE_A, FILE_B], review: ctl }));

    const header = document.querySelector<HTMLElement>(
      '[data-slot="review-file-card"][data-path="src/a.ts"] [data-slot="review-comments-mark"]',
    )!;
    const tree = document.querySelector<HTMLElement>(
      '[role="treeitem"][title="src/a.ts"] [data-slot="tree-comments"]',
    )!;
    expect(header.className).toContain('text-success');
    expect(tree.getAttribute('aria-label')).toBe(
      header.getAttribute('aria-label'),
    );
  });

  it('reserves no mark column in a folder where no row has a mark', async () => {
    await mount(screen({ changes: [FILE_A, FILE_B] }));

    expect(document.querySelector('[data-slot="tree-marks"]')).toBeNull();
    for (const row of document.querySelectorAll<HTMLElement>(
      '[role="treeitem"]',
    )) {
      const line = row.querySelector('[data-slot="tree-line"]')!;
      expect(line.parentElement!.lastElementChild).toBe(line);
    }
  });

  it('lets a file’s figures leave its line before its name gives way, and names its kind', async () => {
    await mount(screen({ changes: [FILE_A, ADDED] }));

    const row = document.querySelector<HTMLElement>(
      '[role="treeitem"][title="src/new.ts"]',
    )!;
    const line = row.querySelector<HTMLElement>('[data-slot="tree-line"]')!;
    expect(line.className).toContain('flex-wrap');
    expect(line.className).toContain('overflow-hidden');
    expect(line.className).toContain('h-[18px]');
    expect(line.firstElementChild!.getAttribute('data-slot')).toBe('tree-name');
    expect(line.lastElementChild!.getAttribute('data-slot')).toBe(
      'tree-figures',
    );
    expect(
      row
        .querySelector('[data-slot="tree-file-kind"]')!
        .getAttribute('aria-label'),
    ).toBe('added');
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

  it('keeps only the last extension when the dotted end is long', () => {
    expect(splitName('a.very.long.dotted.name.config.ts')).toEqual([
      'a.very.long.dotted.name.config',
      '.ts',
    ]);
  });

  it('keeps the last six characters of a long name with no extension', () => {
    expect(splitName('abcdefghijklmnop')).toEqual(['abcdefghij', 'klmnop']);
  });
});

describe('ChangesReviewDialog — a heading folds on a press anywhere but its own controls', () => {
  it('folds a file from anywhere on its header, its path included, but not from its copy button', async () => {
    await mount(screen({ changes: [FILE_A] }));

    const card = () =>
      document.querySelector<HTMLElement>(
        '[data-slot="review-file-card"][data-path="src/a.ts"]',
      )!;
    const header = () =>
      card().querySelector<HTMLElement>('[data-slot="review-file-heading"]')!;
    const open = () =>
      card().querySelector('[data-slot="review-diff"]') !== null;
    expect(open()).toBe(true);

    await press(
      header().querySelector<HTMLElement>('[aria-label="Copy path"]')!,
    );
    expect(open()).toBe(true);

    await press(header().querySelector<HTMLElement>('span.font-mono')!);
    expect(open()).toBe(false);
    await press(header());
    expect(open()).toBe(true);
    expect(header().className).toContain('cursor-pointer');
  });
});

describe('ChangesReviewDialog — the gutter, as GitHub draws it', () => {
  it('tints the number cells by the line’s kind, parts them from the code with a rule and keeps the sign a column of its own', async () => {
    await mount(screen({ changes: [FILE_B] }));

    const rows = [
      ...document.querySelectorAll<HTMLElement>(
        '[data-path="src/b.ts"] [data-slot="review-diff-rows"] > .group\\/line',
      ),
    ];
    const [removed, added, context] = rows;
    expect(
      [...removed!.children]
        .slice(0, 2)
        .every((cell) => cell.className.includes('bg-destructive/20')),
    ).toBe(true);
    expect(
      [...added!.children]
        .slice(0, 2)
        .every((cell) => cell.className.includes('bg-success/20')),
    ).toBe(true);
    expect(
      [...context!.children]
        .slice(0, 2)
        .every((cell) => cell.className.includes('bg-muted/40')),
    ).toBe(true);
    for (const row of rows) {
      const sign = row.children[2]!;
      expect(sign.getAttribute('data-slot')).toBe('review-line-sign');
      expect(sign.className).toContain('border-l');
    }
    expect(added!.children[2]!.textContent).toBe('+');
    expect(removed!.children[2]!.textContent).toBe('−');
  });

  it('draws a hunk header as a full-width band with a gutter cell as wide as the number columns', async () => {
    await mount(screen({ changes: [FILE_B] }));

    const rows = document.querySelector<HTMLElement>(
      '[data-path="src/b.ts"] [data-slot="review-diff-rows"]',
    )!;
    expect(rows.style.getPropertyValue('--review-numbers')).toBe('2');
    const band = rows.querySelector<HTMLElement>(
      '[data-slot="review-diff-band"]',
    )!;
    expect(band.className).toContain('grid-cols-(--review-gutter)');
    expect(band.className).toContain('bg-info/10');
    expect(band.children[0]!.className).toContain(
      'col-span-(--review-numbers)',
    );
    expect(band.children[1]!.textContent).toContain('@@ -1,2 +1,2 @@');
  });
});

describe('ChangesReviewDialog — a wrapped line keeps its gutter whole', () => {
  it('stretches the number cells and the sign over the whole row, keeps the numbers at its top and stands the + by its first line', async () => {
    await mount(screen({ changes: [FILE_B] }));

    const rows = [
      ...document.querySelectorAll<HTMLElement>(
        '[data-path="src/b.ts"] [data-slot="review-diff-rows"] > .group\\/line',
      ),
    ];
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      expect(row.className).toContain('items-stretch');
      expect(row.className).not.toContain('items-start');
      const sign = row.querySelector<HTMLElement>(
        '[data-slot="review-line-sign"]',
      )!;
      expect(sign.className).toContain('border-l');
      expect(sign.className).toContain('border-border');
      expect(sign.className).not.toContain('border-border/');
    }
    const number = must('Comment on new line 2');
    expect(number.className).toContain('items-start');
    for (const add of document.querySelectorAll<HTMLElement>(
      '[data-slot="review-line-add"]',
    )) {
      expect(add.className).toContain('top-[0.625rem]');
      expect(add.className).not.toContain('top-1/2');
    }
  });
});

describe('ChangesReviewDialog — a Viewed file’s tick takes its kind’s place', () => {
  it('draws the tick where the kind’s dot stood, named with the kind, and no second tick among the marks', async () => {
    await mount(
      screen({
        changes: [FILE_A, FILE_B],
        review: review({ comments: [comment()] }),
      }),
    );
    await press(must('Viewed src/a.ts'));

    const row = document.querySelector<HTMLElement>(
      '[role="treeitem"][title="src/a.ts"]',
    )!;
    const ticks = row.querySelectorAll('[data-slot="tree-viewed"]');
    expect(ticks).toHaveLength(1);
    expect(ticks[0]!.getAttribute('aria-label')).toBe('Viewed · modified');
    expect(row.querySelector('[data-slot="tree-file-kind"]')).toBeNull();
    expect(
      row.querySelector('[data-slot="tree-marks"] [data-slot="tree-viewed"]'),
    ).toBeNull();
    expect(
      row.querySelector('[data-slot="tree-marks"] [data-slot="tree-comments"]'),
    ).not.toBeNull();
  });
});

describe('ChangesReviewDialog — a Viewed file’s tick wears its kind’s hue', () => {
  const ADDED_FILE = change({
    path: 'src/new.ts',
    status: 'added',
    diff: '@@ -0,0 +1,1 @@\n+export const a = 1;',
    added: 1,
    removed: 0,
  });
  const DELETED_FILE = change({
    path: 'src/old.ts',
    status: 'deleted',
    diff: '@@ -1,1 +0,0 @@\n-export const b = 2;',
    added: 0,
    removed: 1,
  });

  it.each([
    ['src/new.ts', 'added', 'text-success'],
    ['src/old.ts', 'deleted', 'text-destructive'],
    ['src/a.ts', 'modified', 'text-muted-foreground'],
  ])(
    'ticks %s, a file %s, in %s, named with its kind',
    async (path, kind, tone) => {
      await mount(
        screen({
          changes: [FILE_A, ADDED_FILE, DELETED_FILE],
          review: review({ comments: [comment({ path })] }),
        }),
      );
      await press(must(`Viewed ${path}`));

      const row = document.querySelector<HTMLElement>(
        `[role="treeitem"][title="${path}"]`,
      )!;
      const tick = row.querySelector<HTMLElement>('[data-slot="tree-viewed"]')!;
      expect(tick.getAttribute('aria-label')).toBe(`Viewed · ${kind}`);
      expect(tick.className).toContain(tone);
      for (const other of [
        'text-success',
        'text-destructive',
        'text-muted-foreground',
      ].filter((one) => one !== tone)) {
        expect(tick.className).not.toContain(other);
      }
      expect(row.querySelectorAll('[data-slot="tree-viewed"]')).toHaveLength(1);
      expect(row.querySelector('[data-slot="tree-comments"]')).not.toBeNull();
    },
  );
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

  it('keeps only the last extension when that leaves a few letters of the start', () => {
    expect(fitName('Chats.spec.tsx', upTo(10))).toBe('Chats….tsx');
    expect(fitName('Chats.spec.tsx', upTo(8))).toBe('Cha….tsx');
  });

  it('drops a dot the cut leaves before the ellipsis', () => {
    expect(fitName('Chats.spec.tsx', upTo(11))).toBe('Chats….tsx');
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

  it('docks in the feed itself, no box between them scrolling or clipping as one', async () => {
    await mount(screen({ changes: [FILE_A] }));

    expect(await boxesTrappingTheRow()).toEqual([]);
  });

  it('keeps a file heading moving with its card, which a sticky heading in the feed no longer would', async () => {
    await mount(screen({ changes: [FILE_A] }));

    const heading = document.querySelector<HTMLElement>(
      '[data-slot="review-file-heading"]',
    )!;
    expect(heading.className).not.toMatch(/(^|\s)sticky(\s|$)/);
  });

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
              answered: true,
              local: {
                folder: FOLDER,
                primary: true,
                changes: [FILE_A],
                upstreamBase: null,
                pullRequest: { repository: 'acme/web', headRefName: 'feat/2' },
              },
            },
          ],
          omitted: 0,
          hasPullRequests: true,
        },
      }),
    );

    expect(await boxesTrappingTheRow()).toEqual([]);
  });
});

describe('ChangesReviewDialog — the commits of each group', () => {
  const WORKTREE = '/repo/.claude/worktrees/cw-1256-padding';
  const WORKTREE_BASE = 'c'.repeat(40);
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

  it('reads the thread’s folder past the base its changes are measured against and folds the commits', async () => {
    listCommits.mockResolvedValue(answered([COMMIT]));
    await mount(screen());

    expect(listCommits).toHaveBeenCalledExactlyOnceWith(FOLDER, BASE);
    expect(foldHeads()).toEqual(['Commits (1)']);
    expect(document.querySelector('[data-slot="commit-row"]')).toBeNull();

    await press(
      document.querySelector<HTMLElement>(
        '[data-slot="commits-fold"] > button',
      )!,
    );

    expect(
      document.querySelector('[data-slot="commit-row"]')?.textContent,
    ).toContain('feat: pad the total');
  });

  it('reads a worktree past the base of its own and names it', async () => {
    await mount(
      screen({
        elsewhere: [
          {
            folder: WORKTREE,
            changes: [FILE_A],
            upstreamBase: null,
            baseSha: WORKTREE_BASE,
          },
        ],
      }),
    );

    expect(listCommits.mock.calls).toEqual([
      [FOLDER, BASE],
      [WORKTREE, WORKTREE_BASE],
    ]);
    expect(foldHeads()).toEqual([
      'Commits (0)',
      'Commits (0)in cw-1256-padding',
    ]);
  });

  it('draws no fold for a folder whose base could not be read', async () => {
    await mount(screen({ baseSha: null }));

    expect(listCommits).not.toHaveBeenCalled();
    expect(foldHeads()).toEqual([]);
  });

  it('reads the commits again on the Refresh press', async () => {
    await mount(screen());

    await act(async () => {
      document
        .querySelector<HTMLButtonElement>('[aria-label="Refresh"]')!
        .click();
    });

    expect(listCommits).toHaveBeenCalledTimes(2);
  });

  it('keeps an opened fold open while the screen reads its changes again on Refresh', async () => {
    listCommits.mockResolvedValue(answered([COMMIT]));
    await mount(screen());
    await press(
      document.querySelector<HTMLElement>(
        '[data-slot="commits-fold"] > button',
      )!,
    );

    await update(screen({ loading: true }));
    await update(screen());

    expect(
      document
        .querySelector('[data-slot="commits-fold"]')
        ?.getAttribute('data-state'),
    ).toBe('open');
    expect(
      document.querySelector('[data-slot="commit-row"]')?.textContent,
    ).toContain('feat: pad the total');
  });

  it('keeps an opened worktree fold open across a window focus read, and the closed one closed', async () => {
    listCommits.mockResolvedValue(answered([COMMIT]));
    const withWorktree = (over: Partial<ScreenInput> = {}): ScreenInput =>
      screen({
        elsewhere: [
          {
            folder: WORKTREE,
            changes: [FILE_A],
            upstreamBase: null,
            baseSha: WORKTREE_BASE,
          },
        ],
        ...over,
      });
    await mount(withWorktree());
    await press(
      document.querySelectorAll<HTMLElement>(
        '[data-slot="commits-fold"] > button',
      )[1]!,
    );

    await act(async () => {
      window.dispatchEvent(new Event('focus'));
    });
    await update(withWorktree({ loading: true }));
    await update(withWorktree());

    expect(
      [
        ...document.querySelectorAll<HTMLElement>('[data-slot="commits-fold"]'),
      ].map((fold) => fold.getAttribute('data-state')),
    ).toEqual(['closed', 'open']);
  });

  it('keeps the fold on a phone-width screen', async () => {
    stubViewport(true);
    listCommits.mockResolvedValue(answered([COMMIT]));
    await mount(screen());

    expect(foldHeads()).toEqual(['Commits (1)']);
  });

  it('asks the host for a pull request’s commits only when its fold is opened', async () => {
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
    expect(foldHeads()).toEqual(['Commits']);

    await press(
      document.querySelector<HTMLElement>(
        '[data-slot="commits-fold"] > button',
      )!,
    );

    expect(getPullRequestCommits).toHaveBeenCalledExactlyOnceWith([ref]);
    expect(foldHeads()).toEqual(['Commits (2)']);
  });
});
