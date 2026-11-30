// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { RunGoals } from './goals-section';
import { ThreadInspector, type ThreadInspectorProps } from './thread-inspector';
import type { ChatTimelineState } from './use-chat-timeline';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const READ_TIMELINE: ChatTimelineState = {
  runId: 'run-1',
  status: 'ready',
  markers: [],
  partialReason: null,
  events: [],
  eventsPartialReason: null,
};

const NO_GOALS: RunGoals = { goals: [], outcome: null };

function inspector(
  over: Partial<ThreadInspectorProps> = {},
): ThreadInspectorProps {
  return {
    tab: 'agents',
    onTabChange: vi.fn(),
    placement: 'column',
    onClose: vi.fn(),
    agents: { agents: [], onOpenThread: vi.fn() },
    progress: {
      goals: NO_GOALS,
      stages: undefined,
      agentName: () => 'Agent',
      timeline: { timeline: READ_TIMELINE, inProgress: false, onJump: vi.fn() },
    },
    changes: {
      summary: null,
      truncated: false,
      onReview: vi.fn(),
      unsentComments: 0,
      folder: null,
      branch: null,
      pullRequests: [],
      pullRequestOutcomes: [],
    },
    context: { metrics: null, loading: false, error: null },
    notes: { threadNotes: null, teamNotes: [], agentName: () => 'Agent' },
    ...over,
  };
}

let container: HTMLDivElement | null = null;
let root: Root | null = null;

function render(props: ThreadInspectorProps): HTMLDivElement {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root!.render(<ThreadInspector {...props} />);
  });
  return container;
}

function click(element: Element | null): void {
  act(() => {
    (element as HTMLElement | null)?.click();
  });
}

function tabNamed(el: HTMLElement, name: string): HTMLElement | null {
  return (
    Array.from(el.querySelectorAll<HTMLElement>('[role="tab"]')).find(
      (tab) => tab.textContent?.trim().startsWith(name) === true,
    ) ?? null
  );
}

afterEach(() => {
  if (root !== null) {
    act(() => {
      root!.unmount();
    });
  }
  container?.remove();
  container = null;
  root = null;
});

describe('ThreadInspector tabs', () => {
  it('names the five tabs and marks the one the owner selects', () => {
    const el = render(inspector({ tab: 'progress' }));

    const tabs = Array.from(el.querySelectorAll('[role="tab"]')).map((tab) =>
      tab.textContent?.trim(),
    );
    expect(tabs.map((label) => label?.replace(/\d+$/, '').trim())).toEqual([
      'Agents',
      'Progress',
      'Changes',
      'Context',
      'Notes',
    ]);
    expect(tabNamed(el, 'Progress')?.getAttribute('aria-selected')).toBe(
      'true',
    );
    expect(tabNamed(el, 'Agents')?.getAttribute('aria-selected')).toBe('false');
  });

  it('asks the owner for the tab a press names', () => {
    const onTabChange = vi.fn();
    const el = render(inspector({ onTabChange }));

    click(tabNamed(el, 'Changes'));

    expect(onTabChange).toHaveBeenCalledWith('changes');
  });

  it('draws only the selected tab’s body', () => {
    const el = render(inspector({ tab: 'changes' }));
    expect(el.textContent).not.toContain('No agents in this run');
    expect(el.querySelector('[data-tab="changes"]')).not.toBeNull();

    act(() => {
      root!.render(<ThreadInspector {...inspector({ tab: 'agents' })} />);
    });
    expect(el.textContent).toContain('No agents in this run');
    expect(el.querySelector('[data-tab="changes"]')).toBeNull();
  });

  it('closes the column through its own × control', () => {
    const onClose = vi.fn();
    const el = render(inspector({ onClose }));

    click(el.querySelector('button[aria-label="Close thread inspector"]'));

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('goes back to the thread through the page’s back control', () => {
    const onClose = vi.fn();
    const el = render(inspector({ placement: 'page', onClose }));

    expect(el.querySelector('[data-placement="page"]')).not.toBeNull();
    click(el.querySelector('button[aria-label="Back to the thread"]'));

    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('ThreadInspector Changes tab', () => {
  it('opens the review and says how many comments are not sent yet', () => {
    const onReview = vi.fn();
    const el = render(
      inspector({
        tab: 'changes',
        changes: {
          summary: null,
          truncated: false,
          onReview,
          unsentComments: 2,
          folder: null,
          branch: null,
          pullRequests: [],
          pullRequestOutcomes: [],
        },
      }),
    );

    expect(el.textContent).toContain('2 comments not sent');
    const review = Array.from(el.querySelectorAll('button')).find(
      (button) => button.textContent?.trim() === 'Review changes',
    );
    click(review ?? null);

    expect(onReview).toHaveBeenCalledTimes(1);
  });
});
