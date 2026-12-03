// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { CardLayoutProvider } from '../components/transcript-card';
import {
  SettledCardHeader,
  settledFoldKey,
  settledSummary,
  startsCollapsed,
  useSettledFold,
} from './settled-fold';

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
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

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
  it('keeps the key of a card still waiting on the user', () => {
    expect(settledFoldKey('card:req-1', null)).toBe('card:req-1');
  });

  it('gives an answered card a key of its own, apart from the pending one', () => {
    expect(settledFoldKey('card:req-1', true)).toBe('card:req-1:answered');
    expect(settledFoldKey('card:req-1', false)).toBe('card:req-1:answered');
  });

  it('has no key for a card that has none', () => {
    expect(settledFoldKey(undefined, true)).toBeUndefined();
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

  it('lets the reader’s press decide either way', () => {
    expect(startsCollapsed(false, true)).toBe(false);
    expect(startsCollapsed(true, null)).toBe(true);
  });
});

describe('settledSummary', () => {
  it('joins the known parts with a dot and drops the empty ones', () => {
    expect(
      settledSummary('You approved', null, '', '  Saved  ', undefined),
    ).toBe('You approved · Saved');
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
    expect(
      container.querySelector('[data-slot="settled-card-summary"]')
        ?.textContent,
    ).toBe('You approved · Dev team');
    expect(container.querySelector('[data-slot="card-body"]')).toBeNull();
  });

  it('colours the summary by outcome: success when it went through, destructive when not', () => {
    act(() => root.render(<Settled verdict={true} />));
    expect(
      container.querySelector('[data-slot="settled-card-summary"]')?.className,
    ).toContain('text-success');
    act(() => root.render(<Settled verdict={false} />));
    expect(
      container.querySelector('[data-slot="settled-card-summary"]')?.className,
    ).toContain('text-destructive');
  });

  it('opens on one press and folds again on the next', () => {
    act(() => root.render(<Settled verdict={true} />));
    pressToggle();
    expect(toggleOf()?.getAttribute('aria-expanded')).toBe('true');
    expect(container.querySelector('[data-slot="card-body"]')).not.toBeNull();
    expect(
      container.querySelector('[data-slot="settled-card-summary"]'),
    ).toBeNull();
    pressToggle();
    expect(toggleOf()?.getAttribute('aria-expanded')).toBe('false');
    expect(container.querySelector('[data-slot="card-body"]')).toBeNull();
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
