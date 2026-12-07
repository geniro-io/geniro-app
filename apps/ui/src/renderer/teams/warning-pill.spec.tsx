// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  needSetupLabel,
  ProblemBanner,
  type TeamProblem,
  WarningPill,
} from './warning-pill';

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

describe('needSetupLabel', () => {
  it('agrees with its count', () => {
    expect(needSetupLabel(1)).toBe('1 needs setup');
    expect(needSetupLabel(2)).toBe('2 need setup');
  });
});

describe('ProblemBanner', () => {
  it('keeps the problem on a line of its own and puts its fix and +N more on the line under it', () => {
    act(() =>
      root.render(
        <ProblemBanner problems={PROBLEMS} onGoToMember={() => undefined} />,
      ),
    );
    const actions = container.querySelector(
      '[data-slot="problem-banner-actions"]',
    );
    expect(
      [...(actions?.querySelectorAll('button') ?? [])].map(
        (button) => button.textContent,
      ),
    ).toEqual(['Sign in', '+1 more']);
    expect(actions?.textContent).not.toContain('Not signed in to Cursor');
  });

  it('names the first problem with its member and offers its fix', () => {
    const run = vi.fn();
    act(() =>
      root.render(
        <ProblemBanner
          problems={[{ ...PROBLEMS[0]!, fix: { label: 'Sign in', run } }]}
          onGoToMember={() => undefined}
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

  it('draws nothing for no problems, and lists every problem from its count', () => {
    act(() =>
      root.render(
        <ProblemBanner problems={[]} onGoToMember={() => undefined} />,
      ),
    );
    expect(container.querySelector('[data-slot="problem-banner"]')).toBeNull();
    act(() =>
      root.render(
        <ProblemBanner problems={PROBLEMS} onGoToMember={() => undefined} />,
      ),
    );
    act(() =>
      [...container.querySelectorAll('button')]
        .find((button) => button.textContent === '+1 more')!
        .click(),
    );
    const rows = [
      ...document.body.querySelectorAll('[data-slot="team-problem"]'),
    ];
    expect(rows.map((row) => row.textContent ?? '')).toEqual([
      expect.stringContaining('Not signed in to Cursor'),
      expect.stringContaining('2 MCP servers stay off.'),
    ]);
  });

  it('lists all three problems with their fixes from the count, and a fix runs and closes the list', () => {
    const runs = [vi.fn(), vi.fn(), vi.fn()];
    const problems: TeamProblem[] = [
      { ...PROBLEMS[0]!, fix: { label: 'Sign in', run: runs[0]! } },
      {
        key: 'servers',
        members: [{ id: 'grace', name: 'Grace' }],
        message: '2 MCP servers stay off.',
        level: 'warning',
        fix: { label: 'Open MCP', run: runs[1]! },
      },
      {
        key: 'grace-role',
        members: [{ id: 'grace', name: 'Grace' }],
        message: 'Has no role yet.',
        level: 'warning',
        fix: { label: 'Choose model', run: runs[2]! },
      },
    ];
    act(() =>
      root.render(
        <ProblemBanner problems={problems} onGoToMember={() => undefined} />,
      ),
    );
    act(() =>
      [...container.querySelectorAll('button')]
        .find((button) => button.textContent === '+2 more')!
        .click(),
    );
    const rows = () => [
      ...document.body.querySelectorAll('[data-slot="team-problem"]'),
    ];
    expect(rows().map((row) => row.textContent ?? '')).toEqual([
      expect.stringContaining('Not signed in to Cursor'),
      expect.stringContaining('2 MCP servers stay off.'),
      expect.stringContaining('Has no role yet.'),
    ]);
    expect(
      rows().map((row) =>
        [...row.querySelectorAll('button')].map((button) => button.textContent),
      ),
    ).toEqual([
      ['Sign in', 'Go to Ada'],
      ['Open MCP', 'Go to Grace'],
      ['Choose model', 'Go to Grace'],
    ]);
    act(() =>
      [...rows()[1]!.querySelectorAll('button')]
        .find((button) => button.textContent === 'Open MCP')!
        .click(),
    );
    expect(runs[1]).toHaveBeenCalledTimes(1);
    expect(rows()).toHaveLength(0);
  });
});
