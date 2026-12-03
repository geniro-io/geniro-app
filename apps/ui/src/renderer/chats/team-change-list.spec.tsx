// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { REPLACE_TO_AUTO_PROPOSAL } from './__fixtures__/member-team-proposals';
import { ApprovalCard } from './approval-card';
import { PROPOSE_TEAM } from './geniro-tool';
import { changeLineCounts, LineCounts } from './team-change-list';
import { NOT_SET, type PhrasedChange } from './team-proposal-changes';
import { ThreadUiMemoryContext } from './thread-ui-memory';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

function render(element: React.ReactElement): HTMLDivElement {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root!.render(element);
  });
  return container;
}

afterEach(() => {
  act(() => {
    root?.unmount();
  });
  container?.remove();
  root = null;
  container = null;
});

const click = (node: HTMLElement): void => {
  act(() => {
    node.click();
  });
};

const changeRow = (el: HTMLElement, key: string): HTMLElement =>
  el.querySelector<HTMLElement>(
    'li[data-slot="team-change-entry"][data-change="' + key + '"]',
  )!;

const changeOf = (lines: PhrasedChange['lines']): PhrasedChange => ({
  key: 'member:coder',
  scope: 'member',
  id: 'coder',
  kind: 'changed',
  name: 'Coder',
  toAuto: false,
  lines,
});

const longLine = (
  field: string,
  before: string,
  after: string,
): PhrasedChange['lines'][number] => ({
  field,
  label: 'Instructions',
  before,
  after,
  long: true,
  toAuto: false,
});

describe('changeLineCounts', () => {
  it('sums the lines every long text adds and removes, and ignores the short fields', () => {
    expect(
      changeLineCounts(
        changeOf([
          {
            field: 'approval',
            label: 'Approval',
            before: 'Asks first',
            after: 'Runs without asking',
            long: false,
            toAuto: true,
          },
          longLine('instructions', 'a\nb\nc', 'a\nB\nc\nd'),
          longLine('howToWork', 'x', 'y\nz'),
        ]),
      ),
    ).toEqual({ added: 4, removed: 2 });
  });

  it('counts a cleared text’s lines as removed', () => {
    expect(
      changeLineCounts(
        changeOf([longLine('instructions', 'one\ntwo', NOT_SET)]),
      ),
    ).toEqual({ added: 0, removed: 2 });
  });

  it('counts a text that was not set before as added', () => {
    expect(
      changeLineCounts(
        changeOf([longLine('instructions', NOT_SET, 'p\nq\nr')]),
      ),
    ).toEqual({ added: 3, removed: 0 });
  });

  it('counts the whole text of an added block as added, and of a removed one as removed', () => {
    const block = (kind: PhrasedChange['kind']): PhrasedChange => ({
      key: 'block:style',
      scope: 'block',
      id: 'style',
      kind,
      name: 'Style',
      toAuto: false,
      lines: [],
    });
    expect(changeLineCounts(block('added'), 'a\nb\nc')).toEqual({
      added: 3,
      removed: 0,
    });
    expect(changeLineCounts(block('removed'), 'a\nb')).toEqual({
      added: 0,
      removed: 2,
    });
    expect(changeLineCounts(block('added'))).toBeNull();
  });

  it('is null for a change with no long text', () => {
    expect(
      changeLineCounts(
        changeOf([
          {
            field: 'model',
            label: 'Model',
            before: 'sonnet',
            after: 'opus',
            long: false,
            toAuto: false,
          },
        ]),
      ),
    ).toBeNull();
  });
});

describe('LineCounts', () => {
  it('draws the added and removed counts in their colours', () => {
    const el = render(<LineCounts counts={{ added: 3, removed: 1 }} />);
    expect(el.querySelector('[data-count="added"]')?.textContent).toBe('+3');
    expect(el.querySelector('[data-count="removed"]')?.textContent).toBe('−1');
  });
});

describe('a replacement’s change entries', () => {
  const card = () => (
    <ApprovalCard
      toolName={PROPOSE_TEAM}
      input={REPLACE_TO_AUTO_PROPOSAL}
      verdict={null}
      requestId="req-entries"
      onRespond={vi.fn()}
    />
  );

  it('opens each entry by default, and one press on its head folds it, the next unfolds it', () => {
    const el = render(card());
    const reviewer = changeRow(el, 'member:reviewer');
    const head = reviewer.querySelector<HTMLButtonElement>(
      'button[aria-expanded]',
    )!;
    expect(head.getAttribute('aria-expanded')).toBe('true');
    expect(reviewer.textContent).toContain(
      'Approval: Runs without asking → Asks first',
    );

    click(head);
    expect(head.getAttribute('aria-expanded')).toBe('false');
    expect(reviewer.textContent).not.toContain(
      'Approval: Runs without asking → Asks first',
    );

    click(head);
    expect(head.getAttribute('aria-expanded')).toBe('true');
    expect(reviewer.textContent).toContain(
      'Approval: Runs without asking → Asks first',
    );
  });

  it('shows on a changed text’s chip its added and removed line counts', () => {
    const el = render(card());
    const chip = el.querySelector<HTMLButtonElement>(
      '[data-slot="team-change-chips"] button[data-change="member:coder"]',
    )!;
    expect(
      chip.querySelector(
        '[data-slot="change-line-counts"] [data-count="added"]',
      )?.textContent,
    ).toBe('+1');
    expect(
      chip.querySelector(
        '[data-slot="change-line-counts"] [data-count="removed"]',
      )?.textContent,
    ).toBe('−0');
  });

  it('remembers a folded entry in the thread, so it stays folded when the card is drawn again', () => {
    const inThread = () => (
      <ThreadUiMemoryContext.Provider value="run-entry-folds">
        {card()}
      </ThreadUiMemoryContext.Provider>
    );
    const headOf = (el: HTMLElement) =>
      changeRow(el, 'member:reviewer').querySelector<HTMLButtonElement>(
        'button[aria-expanded]',
      )!;
    const first = render(inThread());
    click(headOf(first));
    expect(headOf(first).getAttribute('aria-expanded')).toBe('false');
    act(() => {
      root?.unmount();
    });
    container?.remove();
    const again = render(inThread());
    expect(headOf(again).getAttribute('aria-expanded')).toBe('false');
  });
});
