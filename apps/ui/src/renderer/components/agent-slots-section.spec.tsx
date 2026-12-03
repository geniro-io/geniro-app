// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { type SlotsScenario, slotsScenario } from '../__fixtures__/agent-slots';
import { agentSlotsOf, keptSlotsOf } from './agent-slots';
import { AgentSlotsSection } from './agent-slots-section';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let host: HTMLDivElement | null = null;

function mount(scenario: SlotsScenario): {
  onOpenThread: ReturnType<typeof vi.fn>;
  onOpenTask: ReturnType<typeof vi.fn>;
} {
  const { slots, kept } = slotsScenario(scenario);
  const model = agentSlotsOf(slots.projects, slots.queues);
  const onOpenThread = vi.fn();
  const onOpenTask = vi.fn();
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() =>
    root?.render(
      <AgentSlotsSection
        slots={model}
        kept={keptSlotsOf(kept, model)}
        now={Date.now()}
        onOpenThread={onOpenThread}
        onOpenTask={onOpenTask}
      />,
    ),
  );
  return { onOpenThread, onOpenTask };
}

const all = (slot: string): HTMLElement[] => [
  ...document.querySelectorAll<HTMLElement>(`[data-slot="${slot}"]`),
];

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
});

describe('AgentSlotsSection', () => {
  it('counts busy slots against every autopilot slot, with the cards waiting', () => {
    mount('longQueue');

    expect(all('agent-slots-figures')[0]?.textContent).toBe(
      '5 of 5 busy · 15 waiting',
    );
    expect(all('agent-slot-free')).toHaveLength(0);
  });

  it('names the thread, card, team and elapsed time on a busy slot, and opens its thread', () => {
    const { onOpenThread } = mount('busy');
    const team = all('agent-slot-busy').find((row) =>
      row.textContent?.includes('WEB-44'),
    );

    expect(team?.textContent).toContain('Add CSV export to reports');
    expect(team?.textContent).toContain('WEB-44 · Dev team · 3m');
    act(() => team?.click());
    expect(onOpenThread).toHaveBeenCalledWith('run-WEB-44');
  });

  it('draws a free slot for each one nobody holds', () => {
    mount('free');

    expect(all('agent-slot-free')).toHaveLength(5);
    expect(all('agent-slots-figures')[0]?.textContent).toBe('0 of 5 busy');
  });

  it('lists the first three waiting cards in order under its label, the rest behind Show all', () => {
    mount('longQueue');

    expect(document.body.textContent).toContain('Waiting for a slot · 12');
    const web = all('agent-slots-project')[0] as HTMLElement;
    const waiting = () =>
      [...web.querySelectorAll('[data-slot="agent-slot-waiting"]')].map(
        (row) => row.textContent,
      );
    expect(waiting()).toEqual([
      '1WEB-50Update the onboarding copy',
      '2WEB-51Add an audit log for admin actions',
      '3WEB-52Drop the legacy v0 endpoints',
    ]);
    act(() =>
      web.querySelector<HTMLButtonElement>('[data-slot="show-all"]')?.click(),
    );
    expect(waiting()).toHaveLength(12);
  });

  it('opens a waiting or blocked card on its board', () => {
    const { onOpenTask } = mount('longQueue');

    act(() => all('agent-slot-waiting')[0]?.click());
    act(() => all('agent-slot-blocked')[0]?.click());

    expect(onOpenTask.mock.calls).toEqual([
      ['acme-web', 'task-WEB-50'],
      ['acme-web', 'task-WEB-49'],
    ]);
  });

  it('says why a card cannot start, in the daemon’s words', () => {
    mount('longQueue');

    expect(document.body.textContent).toContain('Cannot start · 2');
    expect(all('agent-slot-blocked')[0]?.textContent).toContain(
      'Waits on WEB-41 Fix login redirect loop (In progress).',
    );
  });

  it('says why a paused autopilot starts nothing', () => {
    mount('paused');

    expect(document.body.textContent).toContain('Paused · 0 of 2 running');
    expect(document.body.textContent).toContain(
      'Autopilot hit your usage limit',
    );
  });

  it('draws a project with autopilot off as its running threads, or one line when idle', () => {
    mount('noAutopilot');

    expect(document.body.textContent).toContain(
      'No project runs on autopilot: nothing here is limited.',
    );
    expect(document.body.textContent).toContain(
      'Autopilot off · 1 running · no limit',
    );
    expect(all('agent-slots-idle').map((line) => line.textContent)).toEqual([
      'acme-webAutopilot off · nothing running',
      'acme-apiAutopilot off · nothing running',
      'infraAutopilot off · nothing running',
    ]);
  });

  it('shows kept agents per thread against the limit, a team by how many of its agents work', () => {
    const { onOpenThread } = mount('longQueue');

    expect(all('kept-agents')[0]?.textContent).toContain(
      '9 of 8 · auto · 6 working',
    );
    expect(document.body.textContent).toContain(
      'Over the limit: nothing waits',
    );
    const team = all('kept-agent-thread').find((row) =>
      row.textContent?.includes('Dev team'),
    );
    expect(team?.textContent).toContain('Dev team · 3 agents');
    expect(team?.textContent).toContain('2 of 3 working');
    act(() => team?.click());
    expect(onOpenThread).toHaveBeenCalledWith('run-WEB-44');
  });

  it('says when an idle kept agent closes', () => {
    mount('free');

    expect(all('kept-agent-thread')[0]?.textContent).toMatch(
      /idle · closes in 4\dm/,
    );
  });
});
