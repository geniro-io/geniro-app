// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ApprovalCard } from './approval-card';
import { goalChangeCardOf } from './goal-cards';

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

const CHANGE = {
  goalId: 'g1',
  kind: 'change',
  why: 'failed',
  failedAt: '2026-11-01T15:42:00.000Z',
  failedExitCode: 1,
  before: {
    text: 'One charge per order',
    check: { command: 'pnpm e2e', folder: '/repo', timeoutMinutes: 10 },
  },
  after: {
    text: 'One charge per order',
    check: { command: 'true', folder: '/repo', timeoutMinutes: 10 },
  },
  reason: null,
  clearsMark: false,
};

const CHECK = {
  commands: [
    {
      goalId: 'g1',
      goalText: 'One charge per order',
      command: 'pnpm e2e retry',
      folder: '/repo',
      timeoutMinutes: 10,
    },
  ],
};

function draw(
  toolName: string,
  input: unknown,
  onRespond: (allow: boolean) => void,
): void {
  act(() =>
    root.render(
      <ApprovalCard
        toolName={toolName}
        input={input}
        verdict={null}
        onRespond={onRespond}
      />,
    ),
  );
}

const press = (name: string): void => {
  const button = [...container.querySelectorAll('button')].find(
    (one) => one.textContent === name,
  );
  if (button === undefined) {
    throw new Error(`no button named ${name}`);
  }
  act(() => button.click());
};

describe('the goal cards', () => {
  it('shows every command of a check card with its goal, and Allow allows it', () => {
    const onRespond = vi.fn();
    draw('goal_check', CHECK, onRespond);
    expect(container.textContent).toContain('pnpm e2e retry');
    expect(container.textContent).toContain('One charge per order');
    press('Allow');
    expect(onRespond).toHaveBeenCalledWith(true);
  });

  it('answers a change card with no for Keep as is, yes for Accept the change', () => {
    const keep = vi.fn();
    draw('goal_change', CHANGE, keep);
    expect(container.textContent).toContain('pnpm e2e');
    expect(container.textContent).toContain('true');
    press('Keep as is');
    expect(keep).toHaveBeenCalledWith(false);

    act(() => root.unmount());
    root = createRoot(container);
    const accept = vi.fn();
    draw('goal_change', CHANGE, accept);
    press('Accept the change');
    expect(accept).toHaveBeenCalledWith(true);
  });

  it('says what the user would no longer confirm, and reads no kind it does not know', () => {
    const confirms = {
      ...CHANGE,
      why: 'confirms',
      before: {
        text: 'The page looks right',
        check: {
          kind: 'picture',
          command: '',
          folder: '/repo',
          timeoutMinutes: 10,
        },
      },
      after: { text: 'The page looks right', check: null },
    };
    draw('goal_change', confirms, vi.fn());
    expect(container.textContent).toContain(
      'asks to change a goal only you confirm',
    );
    expect(container.textContent).toContain('You confirm it by a picture.');
    expect(container.textContent).toContain('it closes on the agent’s word');

    const { check } = confirms.before;
    expect(
      goalChangeCardOf({
        ...confirms,
        before: { ...confirms.before, check: { ...check, kind: 'smell' } },
      }),
    ).toBeNull();
  });

  it('leaves a card it cannot read whole to the permission card, still answerable', () => {
    const onRespond = vi.fn();
    draw('goal_change', { ...CHANGE, after: { text: 'no check' } }, onRespond);
    press('Don’t allow');
    expect(onRespond).toHaveBeenCalledWith(false);
  });
});
