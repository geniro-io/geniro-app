// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';

import { mountIntoDocument } from '../__tests__/mount-into-document';
import type { AgentDisplay } from '../chats/agent-activity';
import { AgentsTab } from '../chats/agents-panel';
import { ThreadFindBar } from '../chats/thread-find-bar';
import { FastActionsPane } from '../settings/fast-actions';
import { DateCalendar } from './ui/date-field';
import {
  PHONE_TOUCH_CLUSTER_CLASS,
  PHONE_TOUCH_CLUSTER_WRAP_CLASS,
  PHONE_TOUCH_REACH_CLASS,
  PHONE_TOUCH_REACH_TIGHT_CLASS,
} from './ui/touch-reach';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const render = mountIntoDocument();
const names = (el: Element | null | undefined): string[] => {
  expect(el, 'the control is drawn').toBeTruthy();
  return (el as HTMLElement).className.split(/\s+/);
};
const REACH = PHONE_TOUCH_REACH_CLASS.split(' ');
const TIGHT = PHONE_TOUCH_REACH_TIGHT_CLASS.split(' ');
const CLUSTER = PHONE_TOUCH_CLUSTER_CLASS.split(' ');

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the 44px pitch of a phone icon cluster', () => {
  it('spreads a cluster of 28px presses 16px apart and widens each press box to 44px, from the phone up to nothing', () => {
    expect(CLUSTER).toEqual(
      expect.arrayContaining([
        'max-sm:gap-[16px]',
        'max-sm:[&>button]:after:min-w-touch',
      ]),
    );
    const wrap = PHONE_TOUCH_CLUSTER_WRAP_CLASS.split(' ');
    expect(wrap).toEqual(expect.arrayContaining(CLUSTER));
    expect(wrap).toContain('sm:contents');
    expect(wrap).toContain('max-sm:flex');
  });

  const agent = (over: Partial<AgentDisplay>): AgentDisplay => ({
    id: 'worker',
    name: 'Worker',
    agent: 'claude',
    model: null,
    inputTokens: null,
    outputTokens: null,
    cacheTokens: null,
    configDir: null,
    status: 'running',
    activeTurns: 2,
    contextTokens: 12_000,
    contextWindowTokens: 200_000,
    spentUsd: 0.004,
    threads: [
      {
        id: 'call-1',
        kind: 'call',
        callIds: ['call-1'],
        openCallIds: [],
        label: 'call-1 · Write a haiku about rivers.',
        title: 'Write a haiku about rivers.',
        status: 'completed',
        sessionId: 'sess-call-1',
        contextTokens: 5_000,
        contextWindowTokens: 200_000,
      },
      {
        id: 'call-2',
        kind: 'call',
        callIds: ['call-2'],
        openCallIds: [],
        label: 'call-2 · Write a haiku about mountains.',
        title: 'Write a haiku about mountains.',
        status: 'completed',
        sessionId: 'sess-call-2',
        contextTokens: 6_000,
        contextWindowTokens: 200_000,
      },
    ],
    ...over,
  });

  it('gives an instance row its fold toggle, ring and terminal in 40px boxes, 6px from its other cells', () => {
    const el = render(
      <AgentsTab
        terminalReasons={new Map([['claude', null]])}
        agents={[agent({})]}
        onOpenThread={vi.fn()}
      />,
    );

    const instance = el.querySelector('[data-slot="agent-instance"]')!;
    const row = instance.firstElementChild!;
    expect(names(row)).toEqual(
      expect.arrayContaining(['max-sm:min-h-touch', 'max-sm:gap-[6px]']),
    );
    expect(names(row.querySelector('button[aria-expanded]'))).toEqual(
      expect.arrayContaining(REACH),
    );
    const controls = row.querySelector('[data-slot="agent-thread-controls"]')!;
    expect(names(controls)).toEqual(
      expect.arrayContaining(PHONE_TOUCH_CLUSTER_WRAP_CLASS.split(' ')),
    );
    expect(
      names(controls.querySelector('[data-slot="context-meter"] button')),
    ).toEqual(expect.arrayContaining(TIGHT));
    expect(
      names(
        controls.querySelector(
          'button[aria-label^="Open terminal for Worker"]',
        ),
      ),
    ).toEqual(expect.arrayContaining(REACH));
  });
});

describe('the 44px phone press of a small icon in its own component', () => {
  it("spreads a fast action's edit and delete to a 40px pitch", () => {
    const el = render(
      <FastActionsPane
        actions={[{ id: 'fa-1', name: 'Review', description: 'Review it.' }]}
        onSave={vi.fn()}
        onDelete={vi.fn()}
      />,
    );

    const controls = el.querySelector('[data-slot="fast-action-controls"]')!;
    expect(names(controls)).toEqual(expect.arrayContaining(CLUSTER));
    for (const label of ['Edit Review', 'Delete Review']) {
      const button = controls.querySelector(`button[aria-label="${label}"]`);
      expect(names(button)).toEqual(expect.arrayContaining(REACH));
    }
  });

  it("reaches past the month arrows of a date's calendar", () => {
    const el = render(<DateCalendar value="2026-05-14" onChange={vi.fn()} />);

    for (const label of ['Previous month', 'Next month']) {
      expect(names(el.querySelector(`button[aria-label="${label}"]`))).toEqual(
        expect.arrayContaining(REACH),
      );
    }
  });

  it("spreads the find bar's previous, next and close to a 40px pitch", () => {
    const el = render(
      <ThreadFindBar
        search={{
          query: 'login',
          setQuery: () => {},
          hits: [],
          partialReason: null,
          loading: false,
          error: null,
          tooShort: false,
          retry: () => undefined,
          reset: () => {},
        }}
        onClose={() => {}}
        onJump={() => {}}
      />,
    );
    const controls = el.querySelector(
      '[data-slot="thread-find-bar-controls"]',
    )!;
    expect(names(controls)).toEqual(
      expect.arrayContaining(PHONE_TOUCH_CLUSTER_WRAP_CLASS.split(' ')),
    );
    for (const label of ['Previous match', 'Next match', 'Close search']) {
      const button = controls.querySelector(`button[aria-label="${label}"]`);
      expect(names(button)).toEqual(expect.arrayContaining(REACH));
      expect(names(button)).toContain('max-sm:size-control');
    }
  });
});
