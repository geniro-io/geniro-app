// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { beforeEach, describe, expect, it } from 'vitest';

import { mountRoots } from '../__tests__/mount-into-document';
import { settledLineOf } from '../__tests__/receipt';
import { CardLayoutProvider } from '../components/transcript-card';
import {
  SettledCardHeader,
  settledFoldKey,
  settledSummary,
  startsCollapsed,
  useCardFold,
  useSettledFold,
} from './settled-fold';
import { ThreadUiMemoryContext } from './thread-ui-memory';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

function Settled({
  memoryKey,
  verdict,
}: {
  memoryKey?: string;
  verdict: boolean | null;
}): React.JSX.Element {
  const fold = useSettledFold(memoryKey, verdict);
  return (
    <>
      <SettledCardHeader
        fold={fold}
        outcome={verdict === true}
        summary={settledSummary(
          verdict === false ? 'You declined' : 'You approved',
          'Dev team',
        )}
        title="Dev team proposal"
      />
      {fold.collapsed ? null : <p data-slot="card-body">Body</p>}
    </>
  );
}

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  ({ root, container } = openRoot());
});

const openRoot = mountRoots();

const toggleOf = (): HTMLButtonElement | null =>
  container.querySelector<HTMLButtonElement>(
    '[data-slot="settled-card-toggle"]',
  );

const pressToggle = (): void => {
  act(() => {
    toggleOf()!.click();
  });
};

describe('settledFoldKey', () => {
  it('gives an answered card a key of its own, apart from the pending one', () => {
    expect(settledFoldKey('card:req-1', true)).toBe('card:req-1:answered');
    expect(settledFoldKey('card:req-1', false)).toBe('card:req-1:answered');
  });
});

describe('startsCollapsed', () => {
  it('starts a pending card open', () => {
    expect(startsCollapsed(null, null)).toBe(false);
  });

  it('starts an answered card folded, whatever the verdict', () => {
    expect(startsCollapsed(null, true)).toBe(true);
    expect(startsCollapsed(null, false)).toBe(true);
  });
});

describe('useSettledFold and SettledCardHeader', () => {
  it('is not foldable while the card waits on the user: a plain header, the body drawn', () => {
    act(() => root.render(<Settled verdict={null} />));
    expect(toggleOf()).toBeNull();
    expect(container.querySelector('[data-slot="card-body"]')).not.toBeNull();
  });

  it('starts folded once answered: its summary on the header, the body not drawn', () => {
    act(() => root.render(<Settled verdict={true} />));
    expect(toggleOf()?.getAttribute('aria-expanded')).toBe('false');
    expect(settledLineOf(container)).toBe('You approved · Dev team');
    expect(container.querySelector('[data-slot="card-body"]')).toBeNull();
  });

  it('remembers the reader’s press in the thread, so a card opened stays open when drawn again', () => {
    const inThread = (verdict: boolean | null) => (
      <ThreadUiMemoryContext.Provider value="run-fold-memory">
        <Settled memoryKey="card:req-memory" verdict={verdict} />
      </ThreadUiMemoryContext.Provider>
    );
    act(() => root.render(inThread(true)));
    pressToggle();
    act(() => root.unmount());
    root = openRoot(container).root;
    act(() => root.render(inThread(true)));
    expect(toggleOf()?.getAttribute('aria-expanded')).toBe('true');
    expect(container.querySelector('[data-slot="card-body"]')).not.toBeNull();
  });

  it('starts an answered card folded even when the reader opened it while it waited', () => {
    function Pending({ verdict }: { verdict: boolean | null }) {
      const [collapsed, setCollapsed] = useCardFold(
        'card:req-pending',
        verdict,
      );
      return (
        <button
          type="button"
          data-slot="pending-toggle"
          data-collapsed={collapsed}
          onClick={() => setCollapsed(false)}
        />
      );
    }
    const inThread = (verdict: boolean | null) => (
      <ThreadUiMemoryContext.Provider value="run-pending-press">
        <Pending verdict={verdict} />
      </ThreadUiMemoryContext.Provider>
    );
    const toggle = () =>
      container.querySelector<HTMLElement>('[data-slot="pending-toggle"]')!;
    act(() => root.render(inThread(null)));
    act(() => toggle().click());
    expect(toggle().dataset.collapsed).toBe('false');
    act(() => root.render(inThread(true)));
    expect(toggle().dataset.collapsed).toBe('true');
  });

  it('keeps keyboard focus on the fold control when a press opens the card and when one folds it', () => {
    act(() => root.render(<Settled verdict={true} />));
    toggleOf()!.focus();
    for (const expanded of ['true', 'false']) {
      pressToggle();
      expect(toggleOf()?.getAttribute('aria-expanded')).toBe(expanded);
      expect(document.activeElement).toBe(toggleOf());
    }
  });

  it('leaves focus where it is when the press did not come from the fold control', () => {
    act(() =>
      root.render(
        <>
          <input />
          <Settled verdict={true} />
        </>,
      ),
    );
    const field = container.querySelector('input')!;
    field.focus();
    pressToggle();
    expect(document.activeElement).toBe(field);
  });

  it('never folds a card in the gallery, which draws it whole', () => {
    act(() =>
      root.render(
        <CardLayoutProvider value="gallery">
          <Settled verdict={true} />
        </CardLayoutProvider>,
      ),
    );
    expect(toggleOf()).toBeNull();
    expect(container.querySelector('[data-slot="card-body"]')).not.toBeNull();
  });
});
