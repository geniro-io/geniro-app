// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ProblemBanner, type TeamProblem, WarningPill } from './warning-pill';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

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

const ADA = { id: 'ada', name: 'Ada' };

const PROBLEMS: TeamProblem[] = [
  {
    key: 'sign-in',
    members: [ADA],
    message: 'Not signed in to Cursor',
    level: 'error',
    fix: { label: 'Sign in', run: () => undefined },
  },
  {
    key: 'servers',
    members: [{ id: 'grace', name: 'Grace' }],
    message: '2 MCP servers stay off.',
    level: 'warning',
  },
];

describe('WarningPill', () => {
  it('draws nothing while there is nothing to fix', () => {
    act(() =>
      root.render(<WarningPill problems={[]} onGoToMember={() => undefined} />),
    );
    expect(container.querySelector('[data-slot="warning-pill"]')).toBeNull();
  });

  it('counts the problems on the pill and lists each one when pressed', () => {
    act(() =>
      root.render(
        <WarningPill problems={PROBLEMS} onGoToMember={() => undefined} />,
      ),
    );
    const pill = container.querySelector<HTMLButtonElement>(
      '[data-slot="warning-pill"]',
    )!;
    expect(pill.textContent).toContain('2 need setup');
    act(() => pill.click());
    const rows = [
      ...document.body.querySelectorAll('[data-slot="team-problem"]'),
    ];
    expect(rows.map((row) => row.textContent ?? '')).toEqual([
      expect.stringContaining('Not signed in to Cursor'),
      expect.stringContaining('2 MCP servers stay off.'),
    ]);
  });
});

describe('ProblemBanner', () => {
  it('names the first problem with its member and offers its fix', () => {
    const run = vi.fn();
    act(() =>
      root.render(
        <ProblemBanner
          problems={[{ ...PROBLEMS[0]!, fix: { label: 'Sign in', run } }]}
        />,
      ),
    );
    expect(
      container.querySelector('[data-slot="problem-banner"]')?.textContent,
    ).toContain('Ada · Not signed in to Cursor');
    act(() =>
      [...container.querySelectorAll('button')]
        .find((button) => button.textContent === 'Sign in')!
        .click(),
    );
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('draws nothing for no problems, and opens the full list from its count', () => {
    const onShowAll = vi.fn();
    act(() => root.render(<ProblemBanner problems={[]} />));
    expect(container.querySelector('[data-slot="problem-banner"]')).toBeNull();
    act(() =>
      root.render(<ProblemBanner problems={PROBLEMS} onShowAll={onShowAll} />),
    );
    act(() =>
      [...container.querySelectorAll('button')]
        .find((button) => button.textContent === '+1 more')!
        .click(),
    );
    expect(onShowAll).toHaveBeenCalledTimes(1);
  });
});
