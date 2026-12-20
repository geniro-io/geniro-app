// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { FastAction } from '../../shared/contracts';
import { mountIntoDocument } from '../__tests__/mount-into-document';
import type { AgentDisplay } from '../chats/agent-activity';
import { AgentsTab } from '../chats/agents-panel';
import { ContextMeter } from '../chats/context-meter';
import { FastActionsButton } from '../chats/fast-actions-button';
import { ThreadFindBar } from '../chats/thread-find-bar';
import { ThreadRequestActions } from '../chats/thread-question-card';
import { ThreadOpenContext } from '../chats/thread-title';
import { ThreadCard } from '../command-center/thread-card';
import { LabelEditor } from '../tasks/label-editor';
import { TaskLabelRemove } from '../tasks/task-chip';
import { CopyButton } from './copy-button';
import { ThreadFoot } from './thread-head';
import {
  PHONE_TOUCH_CLUSTER_CLASS,
  PHONE_TOUCH_CLUSTER_WRAP_CLASS,
  PHONE_TOUCH_REACH_CLASS,
  PHONE_TOUCH_REACH_TALL_CLASS,
  PHONE_TOUCH_REACH_TIGHT_CLASS,
} from './ui/touch-reach';
import { WarnPill } from './warn-pill';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const NOW = Date.parse('2026-11-17T12:00:00Z');

const render = mountIntoDocument();
const names = (el: Element | null | undefined): string[] => {
  expect(el, 'the control is drawn').toBeTruthy();
  return (el as HTMLElement).className.split(/\s+/);
};
const REACH = PHONE_TOUCH_REACH_CLASS.split(' ');
const TALL = PHONE_TOUCH_REACH_TALL_CLASS.split(' ');
const TIGHT = PHONE_TOUCH_REACH_TIGHT_CLASS.split(' ');
const CLUSTER = PHONE_TOUCH_CLUSTER_CLASS.split(' ');

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the 40px pitch of a phone icon cluster', () => {
  it('spreads a cluster of 28px presses 12px apart and widens each press box to 40px, from the phone up to nothing', () => {
    expect(CLUSTER).toEqual(
      expect.arrayContaining([
        'max-sm:gap-[12px]',
        'max-sm:[&>button]:after:min-w-touch',
      ]),
    );
    const wrap = PHONE_TOUCH_CLUSTER_WRAP_CLASS.split(' ');
    expect(wrap).toEqual(expect.arrayContaining(CLUSTER));
    expect(wrap).toContain('sm:contents');
    expect(wrap).toContain('max-sm:flex');
  });

  it("spreads the Command Center card's Open chat, Go to thread and ⋯, whose footer keeps 6px before the next press", () => {
    const el = render(
      <ThreadCard
        title="Fix the login redirect"
        status="working"
        statusText="Working"
        attention="working"
        project="Geniro"
        agentLabel="claude"
        isTeam={false}
        face={{ kind: 'unknown' }}
        pullRequest={null}
        note={null}
        lastMessage={null}
        boardCard={null}
        idleDays={null}
        lastAt={new Date(NOW - 5 * 60_000).toISOString()}
        now={NOW}
        runId="run-1"
        onToggleCard={vi.fn()}
        onOpenInChats={vi.fn()}
      />,
    );

    const actions = el.querySelector('[data-slot="thread-card-actions"]')!;
    expect(names(actions)).toEqual(expect.arrayContaining(CLUSTER));
    for (const slot of ['thread-head-open-chat', 'thread-head-go']) {
      expect(names(actions.querySelector(`[data-slot="${slot}"]`))).toEqual(
        expect.arrayContaining(TALL),
      );
    }
    const foot = el.querySelector('[data-slot="thread-card-foot"]')!;
    expect(names(foot.lastElementChild)).toContain('max-sm:gap-[6px]');
  });

  it('keeps a thread foot 6px between its presses on a phone', () => {
    const el = render(
      <ThreadFoot slot="demo" at={null}>
        <button type="button">A</button>
        <button type="button">B</button>
      </ThreadFoot>,
    );
    const presses = el.querySelector(
      '[data-slot="demo-foot"]',
    )!.lastElementChild!;
    expect(names(presses)).toEqual(
      expect.arrayContaining(['gap-1.5', 'max-sm:gap-[6px]']),
    );
  });

  it('spreads the icon-only ways into a thread that a request card heads, and no worded row', () => {
    const open = vi.fn();
    const icons = render(
      <ThreadOpenContext.Provider value={open}>
        <ThreadRequestActions threadRunId="run-1" title="Billing" iconOnly />
      </ThreadOpenContext.Provider>,
    );
    expect(
      names(icons.querySelector('[data-slot="thread-question-actions"]')),
    ).toEqual(expect.arrayContaining(CLUSTER));

    const worded = render(
      <ThreadOpenContext.Provider value={open}>
        <ThreadRequestActions threadRunId="run-1" title="Billing" />
      </ThreadOpenContext.Provider>,
    );
    expect(
      names(worded.querySelector('[data-slot="thread-question-actions"]')),
    ).not.toContain('max-sm:gap-[12px]');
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

  it("spreads an agent card's Message, Terminal and MCP icons to a 40px pitch in a 40px row", () => {
    const el = render(
      <AgentsTab
        terminalReasons={new Map([['claude', null]])}
        agents={[agent({})]}
        onOpenThread={vi.fn()}
        onMessageMember={vi.fn()}
        onOpenAgentTerminal={vi.fn()}
      />,
    );

    const controls = el.querySelector('[data-slot="agent-controls"]')!;
    expect(names(controls)).toEqual(expect.arrayContaining(CLUSTER));
    expect(names(controls.parentElement)).toContain('max-sm:min-h-touch');
    for (const label of ['Message Worker', 'Open terminal for Worker']) {
      const button = controls.querySelector(`button[aria-label="${label}"]`);
      expect(names(button)).toEqual(expect.arrayContaining(REACH));
      expect(names(button)).toContain('max-sm:size-control');
    }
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

describe('the 40px phone press of a small icon in its own component', () => {
  it('gives the context ring a box as wide as the ring and 6px either side, in the composer and on a card', () => {
    const el = render(
      <ContextMeter
        runId={null}
        contextTokens={50_000}
        contextWindowTokens={200_000}
        contextEstimated={false}
        spentUsd={null}
      />,
    );
    expect(
      names(el.querySelector('[data-slot="context-meter"] button')),
    ).toEqual(expect.arrayContaining(TIGHT));
  });

  it("gives a copy icon the tight box, and leaves a worded copy button to the button's own", () => {
    const el = render(
      <>
        <CopyButton text="x" label="Copy path" />
        <CopyButton text="x" label="Copy details" showLabel />
      </>,
    );
    expect(names(el.querySelector('button[aria-label="Copy path"]'))).toEqual(
      expect.arrayContaining(TIGHT),
    );
    const worded = names(el.querySelector('button[aria-label="Copy details"]'));
    expect(worded).toEqual(expect.arrayContaining(TALL));
    expect(worded).not.toContain('max-sm:after:w-[calc(100%+12px)]');
  });

  it('gives a pill that is a press a tall box as wide as the pill, and a plain pill none', () => {
    const el = render(
      <>
        <WarnPill asButton>Needs setup</WarnPill>
        <WarnPill>Stopped</WarnPill>
      </>,
    );
    const [press, plain] = el.querySelectorAll('[data-slot="warn-pill"]');
    expect(names(press)).toEqual(expect.arrayContaining(TALL));
    expect(names(plain)).not.toContain('max-sm:after:h-touch');
  });

  it("gives the composer's ⚡ the tall box, so the paperclip 2px away keeps its press", () => {
    const action: FastAction = {
      id: 'fa-1',
      name: 'Review the branch',
      description: 'Review it.',
    };
    const el = render(
      <FastActionsButton actions={[action]} onPress={() => {}} />,
    );
    const names_ = names(el.querySelector('[data-slot="fast-actions-button"]'));
    expect(names_).toEqual(expect.arrayContaining(TALL));
    expect(names_).not.toContain('max-sm:after:min-w-touch');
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

  it('gives a label its ✕ the tight box and 20px between wrapped rows of labels, so two ✕ never share a box', () => {
    const el = render(
      <LabelEditor
        labels={['bug', 'quick-win']}
        suggestions={[]}
        onChange={vi.fn()}
      />,
    );
    const remove = el.querySelector('[data-slot="task-label-remove"]');
    expect(names(remove)).toEqual(expect.arrayContaining(TIGHT));
    expect(names(el.firstElementChild)).toEqual(
      expect.arrayContaining(['gap-1.5', 'max-sm:gap-y-[20px]']),
    );

    const alone = render(<TaskLabelRemove label="bug" onRemove={vi.fn()} />);
    expect(alone.querySelector('button')!.getAttribute('aria-label')).toBe(
      'Remove label bug',
    );
  });
});
