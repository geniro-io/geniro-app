// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, describe, expect, it, onTestFinished } from 'vitest';

import { fillStorage } from '../__tests__/full-storage';
import { mountRoots } from '../__tests__/mount-into-document';
import { createComposerDraftStore } from './composer-draft-store';
import {
  forgetThread,
  MAX_REMEMBERED_THREADS,
  readThreadFlag,
  ThreadUiMemoryContext,
  useThreadFlag,
  useThreadOverride,
  writeThreadFlag,
} from './thread-ui-memory';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

afterEach(() => {
  root = null;
  localStorage.clear();
});

const openRoot = mountRoots();

/** A fold reading one flag, so its value is observable in the DOM. */
function Fold({ memoryKey }: { memoryKey?: string }): React.JSX.Element {
  const [open, setOpen] = useThreadFlag(memoryKey, false);
  return (
    <button
      type="button"
      aria-expanded={open}
      onClick={() => setOpen((v) => !v)}>
      {open ? 'open' : 'shut'}
    </button>
  );
}

/** A fold whose default is derived, like a tool group holding a diff. */
function DerivedFold({ derived }: { derived: boolean }): React.JSX.Element {
  const [override, setOverride] = useThreadOverride('derived');
  const open = override ?? derived;
  return (
    <button
      type="button"
      aria-expanded={open}
      onClick={() => setOverride(!open)}>
      {open ? 'open' : 'shut'}
    </button>
  );
}

function render(node: React.ReactElement): void {
  if (root === null) {
    ({ root, container } = openRoot());
  }
  act(() => root!.render(node));
}

const button = (): HTMLButtonElement => container!.querySelector('button')!;

describe('thread UI memory', () => {
  it('keeps a fold per thread across a thread switch and back', () => {
    // The reported defect: a fold opened in one thread came undone on leaving
    // it, and the agents panel's fold followed the user into every thread.
    render(
      <ThreadUiMemoryContext.Provider value="a">
        <Fold memoryKey="block" />
      </ThreadUiMemoryContext.Provider>,
    );
    act(() => button().click());
    expect(button().textContent).toBe('open');

    render(
      <ThreadUiMemoryContext.Provider value="b">
        <Fold memoryKey="block" />
      </ThreadUiMemoryContext.Provider>,
    );
    expect(button().textContent).toBe('shut');

    render(
      <ThreadUiMemoryContext.Provider value="a">
        <Fold memoryKey="block" />
      </ThreadUiMemoryContext.Provider>,
    );
    expect(button().textContent).toBe('open');
  });

  it('remembers a press that SHUT a fold whose default is open', () => {
    // `false` is a choice, not "never pressed" — reading it as absent would
    // make shut the one state a self-opening block could not remember.
    render(
      <ThreadUiMemoryContext.Provider value="a">
        <DerivedFold derived />
      </ThreadUiMemoryContext.Provider>,
    );
    act(() => button().click());
    render(
      <ThreadUiMemoryContext.Provider value="a">
        {null}
      </ThreadUiMemoryContext.Provider>,
    );
    render(
      <ThreadUiMemoryContext.Provider value="a">
        <DerivedFold derived />
      </ThreadUiMemoryContext.Provider>,
    );
    expect(button().textContent).toBe('shut');
    expect(readThreadFlag('a', 'derived')).toBe(false);
  });

  it('wakes a mounted reader when a write comes from elsewhere', () => {
    // The shelf's "All N" opens the panel's fold from another subtree.
    render(
      <ThreadUiMemoryContext.Provider value="a">
        <Fold memoryKey="block" />
      </ThreadUiMemoryContext.Provider>,
    );
    act(() => writeThreadFlag('a', 'block', true));
    expect(button().textContent).toBe('open');
    act(() => forgetThread('a'));
    expect(button().textContent).toBe('shut');
  });

  it('forgets the least recently touched thread past the cap', () => {
    writeThreadFlag('first', 'block', true);
    for (let i = 0; i < MAX_REMEMBERED_THREADS; i += 1) {
      writeThreadFlag(`t-${i}`, 'block', true);
    }
    expect(readThreadFlag('first', 'block')).toBeNull();
    expect(localStorage.getItem('geniro.threadUi.first')).toBeNull();
    expect(readThreadFlag(`t-${MAX_REMEMBERED_THREADS - 1}`, 'block')).toBe(
      true,
    );
  });

  it('drops a deleted thread’s draft and pictures that another surface stored', () => {
    const board = createComposerDraftStore('board');
    const image = {
      key: 'k1',
      mediaType: 'image/png' as const,
      data: 'iVBORw0KGgo=',
      preview: 'data:image/png;base64,iVBORw0KGgo=',
      name: 'shot.png',
      owner: 'a',
    };
    board.drafts.set('a', { text: 'half written', images: [image] });
    board.drafts.set('b', { text: 'kept', images: [] });

    forgetThread('a');

    const after = createComposerDraftStore('board').drafts;
    expect(after.get('a')).toBeUndefined();
    expect(after.get('b')?.text).toBe('kept');
    expect(localStorage.getItem('geniro.questionDraftImages')).not.toContain(
      image.data,
    );
  });

  it('reads a corrupt entry as nothing remembered rather than throwing', () => {
    localStorage.setItem('geniro.threadUi.a', '{not json');
    expect(readThreadFlag('a', 'block')).toBeNull();
    writeThreadFlag('a', 'block', true);
    expect(readThreadFlag('a', 'block')).toBe(true);
  });
});

describe('thread memory on a device whose storage is full', () => {
  it('still folds and unfolds on a press, and forgets a deleted thread', () => {
    onTestFinished(fillStorage());
    render(
      <ThreadUiMemoryContext value="full-run">
        <Fold memoryKey="fold" />
      </ThreadUiMemoryContext>,
    );

    act(() => {
      container!.querySelector('button')!.click();
    });

    expect(container!.querySelector('button')!.textContent).toBe('open');
    expect(readThreadFlag('full-run', 'fold')).toBe(true);
    expect(() => forgetThread('full-run')).not.toThrow();
    expect(readThreadFlag('full-run', 'fold')).toBeNull();
  });
});
