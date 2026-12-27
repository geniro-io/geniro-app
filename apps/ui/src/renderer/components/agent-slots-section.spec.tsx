// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';

import {
  type SlotsFixture,
  type SlotsScenario,
  slotsScenario,
} from '../__fixtures__/agent-slots';
import { mountRoots } from '../__tests__/mount-into-document';
import { agentSlotsOf, keptSlotsOf } from './agent-slots';
import { AgentsAtWork, AgentsOnStandby } from './agent-slots-section';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;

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
  root = openRoot().root;
  act(() =>
    root?.render(
      <>
        <AgentsAtWork
          slots={model}
          now={Date.now()}
          onOpenThread={onOpenThread}
        />
        <AgentsOnStandby
          kept={keptSlotsOf(kept, model)}
          now={Date.now()}
          onOpenThread={onOpenThread}
        />
      </>,
    ),
  );
  return { onOpenThread };
}

const all = (slot: string): HTMLElement[] => [
  ...document.querySelectorAll<HTMLElement>(`[data-slot="${slot}"]`),
];

const openRoot = mountRoots();

describe('AgentsAtWork and AgentsOnStandby', () => {
  it('counts busy slots against the slots of the listed projects, with the cards waiting', () => {
    mount('longQueue');

    expect(all('agent-slots-figures')[0]?.textContent).toBe(
      '5 of 5 busy · 15 waiting',
    );
    expect(all('agent-slot-free')).toHaveLength(0);
  });

  it('names the chat, card, team and elapsed time on a busy slot, and opens its chat', () => {
    const { onOpenThread } = mount('busy');
    const team = all('agent-slot-busy').find((row) =>
      row.textContent?.includes('WEB-44'),
    );

    expect(team?.textContent).toContain('Add CSV export to reports');
    expect(team?.textContent).toContain('WEB-44 · Dev team · 3m');
    act(() => team?.click());
    expect(onOpenThread).toHaveBeenCalledWith('run-WEB-44');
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

  it('shows standby agents per chat against the limit, a team by how many of its agents work', () => {
    const { onOpenThread } = mount('longQueue');

    expect(all('kept-agents')[0]?.textContent).toContain(
      '9 open · 6 working · 3 idle',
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
});
