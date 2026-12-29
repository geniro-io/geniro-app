import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';

import type { MemorySettings } from '../../shared/contracts';
import { AGENT_WRITES_PICTURES } from '../settings/setting-pictures';
import { PictureCard, PicturePicker } from './picture-picker';
import { SettingsPanel, SettingsPanelRow } from './settings-panel';

const OPTIONS = [
  {
    value: 'active',
    label: 'Saved at once',
    picture: AGENT_WRITES_PICTURES.active,
  },
  {
    value: 'pending',
    label: 'Ask me first',
    picture: AGENT_WRITES_PICTURES.pending,
  },
] as const;

/** Pointing at a card, or focusing it, runs its picture. */
const meta = {
  title: 'Components/PicturePicker',
  component: PicturePicker,
  args: {
    label: 'New notes from agents',
    value: 'active',
    options: OPTIONS,
    onSelect: () => undefined,
  },
  render: (args) => {
    const [value, setValue] = useState<string>(args.value);
    return <PicturePicker {...args} value={value} onSelect={setValue} />;
  },
} satisfies Meta<typeof PicturePicker>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {};

/** Nothing to choose while the setting is still being read. */
export const Disabled: Story = { args: { disabled: true } };

const STATES = [
  { name: 'Rest' },
  { name: 'Pointed at', preview: 'hover' },
  { name: 'Pressed', preview: 'active' },
  { name: 'Keyboard focus', preview: 'focus' },
  { name: 'Unavailable', disabled: true },
] as const;

export const States: Story = {
  render: () => (
    <div className="flex flex-col gap-[16px]">
      {[false, true].map((selected) => (
        <div key={String(selected)} className="flex flex-wrap gap-[16px]">
          {STATES.map((state) => (
            <div key={state.name} className="flex w-[120px] flex-col gap-[6px]">
              <PictureCard
                label="Ask me first"
                picture={AGENT_WRITES_PICTURES.pending}
                selected={selected}
                disabled={'disabled' in state}
                data-preview={'preview' in state ? state.preview : undefined}
              />
              <span className="text-[12px] text-muted-foreground">
                {selected ? `Chosen, ${state.name.toLowerCase()}` : state.name}
              </span>
            </div>
          ))}
        </div>
      ))}
    </div>
  ),
};

/** In a settings row: beside the label, or under it in a narrow panel. */
export const InSettings: Story = {
  render: (args) => {
    const [value, setValue] = useState<MemorySettings['agentWrites']>('active');
    const row = (
      <SettingsPanel>
        <SettingsPanelRow layout="cards" label="New notes from agents">
          <PicturePicker
            {...args}
            value={value}
            onSelect={(next) => setValue(next as MemorySettings['agentWrites'])}
          />
        </SettingsPanelRow>
      </SettingsPanel>
    );
    return (
      <div className="flex flex-col gap-[16px]">
        <div className="w-[680px] max-w-full">{row}</div>
        <div className="w-[358px] max-w-full">{row}</div>
      </div>
    );
  },
};
