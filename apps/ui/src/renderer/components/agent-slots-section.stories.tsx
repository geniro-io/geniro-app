import type { Meta, StoryObj } from '@storybook/react-vite';

import { type SlotsScenario, slotsScenario } from '../__fixtures__/agent-slots';
import { ThemePair } from '../__stories__/sheet';
import { agentSlotsOf, keptSlotsOf } from './agent-slots';
import { AgentsAtWork, AgentsOnStandby } from './agent-slots-section';

function Both({
  model,
  kept,
}: {
  model: ReturnType<typeof agentSlotsOf>;
  kept: ReturnType<typeof keptSlotsOf>;
}): React.JSX.Element {
  return (
    <ThemePair surface="block">
      <div className="flex w-[20.5rem] flex-col gap-[12px]">
        <AgentsAtWork
          slots={model}
          now={Date.now()}
          onOpenThread={() => undefined}
        />
        <div aria-hidden="true" className="border-t border-border" />
        <AgentsOnStandby
          kept={kept}
          now={Date.now()}
          onOpenThread={() => undefined}
        />
      </div>
    </ThemePair>
  );
}

function Scenario({
  scenario,
  keptLimit,
}: {
  scenario: SlotsScenario;
  /** A lower limit, to draw the over-the-limit state. */
  keptLimit?: number;
}): React.JSX.Element {
  const { slots, kept } = slotsScenario(scenario);
  const model = agentSlotsOf(slots.projects, slots.queues);
  return (
    <Both
      model={model}
      kept={keptSlotsOf(
        keptLimit === undefined
          ? kept
          : { ...kept, limit: keptLimit, automatic: false },
        model,
      )}
    />
  );
}

const meta = {
  title: 'Components/AgentSlotsSection',
  component: Scenario,
  args: { scenario: 'busy' },
} satisfies Meta<typeof Scenario>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Every slot taken, two cards waiting for one. */
export const AllBusy: Story = {};

/** Autopilot on, nothing running: no project is listed, one line says so. */
export const AllFree: Story = { args: { scenario: 'free' } };

/** Slots in use, nothing waiting, and a card run by hand where autopilot is off. */
export const EmptyQueue: Story = { args: { scenario: 'emptyQueue' } };

/** Twelve cards waiting for a slot, shown as one count, and kept agents over the limit. */
export const LongQueue: Story = { args: { scenario: 'longQueue' } };

/** One project's autopilot waits out a usage limit with cards queued behind it. */
export const Paused: Story = { args: { scenario: 'paused' } };

/** No project runs on autopilot: nothing is limited. */
export const NoAutopilot: Story = { args: { scenario: 'noAutopilot' } };

/** A Run press started more cards than the cap allows. */
export const OverCap: Story = {
  render: () => {
    const { slots, kept } = slotsScenario('busy');
    const web = slots.queues.get('acme-web');
    const queues = new Map(slots.queues);
    if (web !== undefined) {
      queues.set('acme-web', { ...web, cap: 2 });
    }
    const model = agentSlotsOf(slots.projects, queues);
    return <Both model={model} kept={keptSlotsOf(kept, model)} />;
  },
};

/** More agents kept than the user's limit: nothing waits, the idle one closes first. */
export const OverKeptLimit: Story = {
  args: { scenario: 'emptyQueue', keptLimit: 3 },
};
