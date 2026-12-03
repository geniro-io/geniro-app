import type { Meta, StoryObj } from '@storybook/react-vite';

import { type SlotsScenario, slotsScenario } from '../__fixtures__/agent-slots';
import { ThemePair } from '../__stories__/sheet';
import { agentSlotsOf, keptSlotsOf } from './agent-slots';
import { AgentSlotsSection } from './agent-slots-section';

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
    <ThemePair surface="block">
      <div className="w-[20.5rem]">
        <AgentSlotsSection
          slots={model}
          kept={keptSlotsOf(
            keptLimit === undefined
              ? kept
              : { ...kept, limit: keptLimit, automatic: false },
            model,
          )}
          now={Date.now()}
          onOpenThread={() => undefined}
          onOpenTask={() => undefined}
        />
      </div>
    </ThemePair>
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

/** Autopilot on, nothing running: every slot free. */
export const AllFree: Story = { args: { scenario: 'free' } };

/** Slots in use, nothing waiting, and a card run by hand where autopilot is off. */
export const EmptyQueue: Story = { args: { scenario: 'emptyQueue' } };

/** Twelve cards waiting (three shown), two that cannot start, and kept agents over the limit. */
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
    return (
      <ThemePair surface="block">
        <div className="w-[20.5rem]">
          <AgentSlotsSection
            slots={model}
            kept={keptSlotsOf(kept, model)}
            now={Date.now()}
            onOpenThread={() => undefined}
            onOpenTask={() => undefined}
          />
        </div>
      </ThemePair>
    );
  },
};

/** More agents kept than the user's limit: nothing waits, the idle one closes first. */
export const OverKeptLimit: Story = {
  args: { scenario: 'emptyQueue', keptLimit: 3 },
};
