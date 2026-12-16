// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  type SlotsFixture,
  type SlotsScenario,
  slotsScenario,
} from '../__fixtures__/agent-slots';
import { agentSlotsOf, keptSlotsOf } from './agent-slots';
import { AgentSlotsSection } from './agent-slots-section';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let host: HTMLDivElement | null = null;

function mount(
  scenario: SlotsScenario,
  tweak: (fixture: SlotsFixture) => void = () => undefined,
): {
  onOpenThread: ReturnType<typeof vi.fn>;
} {
  const fixture = slotsScenario(scenario);
  tweak(fixture);
  const { slots, kept } = fixture;
  const model = agentSlotsOf(slots.projects, slots.queues);
  const onOpenThread = vi.fn();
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
      />,
    ),
  );
  return { onOpenThread };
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
  it('counts busy slots against the slots of the listed projects, with the cards waiting', () => {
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

  it('draws a free slot for each one nobody holds in a project at work', () => {
    mount('emptyQueue');

    expect(all('agent-slot-free')).toHaveLength(2);
    expect(all('agent-slots-figures')[0]?.textContent).toBe('3 of 5 busy');
    expect(document.body.textContent).not.toContain('No slot is in use.');
  });

  it('draws a project whose cards wait while none runs, with the count', () => {
    mount('free', ({ slots }) => {
      Object.assign(slots.queues.get('acme-web') ?? {}, { waiting: 7 });
    });

    expect(all('agent-slots-project')).toHaveLength(1);
    expect(document.body.textContent).toContain('0 of 3 running');
    expect(all('agent-slots-figures')[0]?.textContent).toBe(
      '0 of 3 busy · 7 waiting',
    );
    expect(all('agent-slots-waiting')[0]?.textContent).toBe(
      '7 waiting for a slot',
    );
    expect(document.body.textContent).not.toContain('No slot is in use.');
  });

  it('draws no project with nothing running or waiting, and says no slot is in use', () => {
    mount('free');

    expect(all('agent-slots-project')).toHaveLength(0);
    expect(document.body.textContent).not.toContain('acme-web');
    expect(all('agent-slots-figures')).toHaveLength(0);
    expect(document.body.textContent).toContain('No slot is in use.');
    expect(all('kept-agents')).toHaveLength(1);
  });

  it('says how many cards wait for a slot in one line, and lists none of them', () => {
    mount('longQueue');

    const [web, api] = all('agent-slots-project');
    const counterOf = (block: HTMLElement | undefined) =>
      block?.querySelector<HTMLElement>('[data-slot="agent-slots-waiting"]');
    expect(counterOf(web)?.textContent).toBe('12 waiting for a slot');
    expect(counterOf(api)?.textContent).toBe('3 waiting for a slot');
    expect(counterOf(web)?.closest('button')).toBeNull();
    expect(all('agent-slot-waiting')).toHaveLength(0);
  });

  it('draws no waiting line when no card waits', () => {
    mount('emptyQueue');

    expect(all('agent-slots-waiting')).toHaveLength(0);
  });

  it('draws no cannot-start block: a card that cannot start shows nowhere in the panel', () => {
    mount('longQueue');

    expect(document.body.textContent).not.toContain('Cannot start');
    expect(all('agent-slot-blocked')).toHaveLength(0);
    expect(document.body.textContent).not.toContain('Waits on WEB-41');
  });

  it('says why a paused autopilot starts nothing, holding no slot while cards wait', () => {
    mount('paused');

    expect(document.body.textContent).toContain('Paused · 0 of 2 running');
    expect(document.body.textContent).toContain(
      'Autopilot hit your usage limit',
    );
    expect(document.body.textContent).toContain('3 waiting for a slot');
    expect(all('agent-slots-project')).toHaveLength(2);
    expect(document.body.textContent).not.toContain('No slot is in use.');
  });

  it('draws no block for a paused project that holds no slot and has nothing waiting', () => {
    mount('paused', ({ slots }) => {
      Object.assign(slots.queues.get('acme-api') ?? {}, {
        waiting: 0,
        queued: [],
      });
    });

    expect(document.body.textContent).not.toContain('acme-api');
    expect(all('agent-slots-project')).toHaveLength(1);
    expect(all('agent-slots-figures')[0]?.textContent).toBe('1 of 3 busy');
  });

  it('draws a project with autopilot off as its running threads, and no other', () => {
    mount('noAutopilot');

    expect(document.body.textContent).toContain(
      'No project runs on autopilot: nothing here is limited.',
    );
    expect(document.body.textContent).toContain(
      'Autopilot off · 1 running · no limit',
    );
    expect(all('agent-slots-project')).toHaveLength(1);
    expect(document.body.textContent).not.toContain('nothing running');
    expect(document.body.textContent).not.toContain('acme-web');
  });

  it('shows kept agents per thread against the limit, a team by how many of its agents work', () => {
    const { onOpenThread } = mount('longQueue');

    expect(all('kept-agents')[0]?.textContent).toContain(
      '9 kept · 6 working · 3 idle',
    );
    expect(document.body.textContent).toContain(
      '1 idle past the limit of 8 (automatic): the idle agent used longest ago closes first. Working agents never close, and nothing waits for this limit.',
    );
    expect(all('kept-legend')[0]?.textContent).toBe(
      'workingidleidle past the limit',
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
