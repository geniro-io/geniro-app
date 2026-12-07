import type { Meta, StoryObj } from '@storybook/react-vite';
import { Clock } from 'lucide-react';

import { ThemePair } from '../../__stories__/sheet';
import { PickerField } from './picker-field';

const meta = {
  title: 'Primitives/PickerField',
  component: PickerField,
  args: {
    slot: 'picker-field',
    label: 'Picker',
    icon: Clock,
    text: '09:00',
    placeholder: false,
    disabled: false,
    panel: () => <div className="p-[8px] text-[13px]">Panel content</div>,
  },
} satisfies Meta<typeof PickerField>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The trigger every picker opens from: an icon, the value, a field's surface. */
export const Default: Story = {};

export const Placeholder: Story = {
  args: { text: 'Pick a value', placeholder: true },
};

export const Disabled: Story = {
  args: { disabled: true },
};

/** The trigger at rest and open, in both themes. */
export const Pair: Story = {
  render: () => (
    <ThemePair>
      <div className="flex flex-col items-start gap-3">
        <PickerField
          slot="picker-field"
          label="Picker"
          icon={Clock}
          text="09:30"
          placeholder={false}
          disabled={false}
          panel={() => null}
        />
        <PickerField
          slot="picker-field"
          label="Picker"
          icon={Clock}
          text="--:--"
          placeholder
          disabled={false}
          panel={() => null}
        />
      </div>
    </ThemePair>
  ),
};
