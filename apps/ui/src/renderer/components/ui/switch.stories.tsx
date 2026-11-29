import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';

import { PhoneWidth, StateGrid, ThemePair } from '../../__stories__/sheet';
import { Switch } from './switch';

function ToggleDemo({
  size,
}: {
  size?: 'default' | 'touch';
}): React.JSX.Element {
  const [checked, setChecked] = useState(true);
  return (
    <Switch
      size={size}
      checked={checked}
      onCheckedChange={setChecked}
      aria-label="Keep the Mac awake while agents work"
    />
  );
}

const meta = {
  title: 'Primitives/Switch',
  component: Switch,
  args: {
    checked: true,
    onCheckedChange: () => {},
    'aria-label': 'Keep the Mac awake while agents work',
  },
} satisfies Meta<typeof Switch>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {
  render: () => <ToggleDemo />,
};

/** Off, on and disabled, in both themes. */
export const Sheet: Story = {
  render: () => (
    <ThemePair>
      <StateGrid
        columns={['Off', 'On', 'Disabled']}
        rows={[
          {
            label: 'Switch',
            cells: [
              <Switch
                key="off"
                checked={false}
                onCheckedChange={() => {}}
                aria-label="Off"
              />,
              <Switch
                key="on"
                checked
                onCheckedChange={() => {}}
                aria-label="On"
              />,
              <Switch
                key="disabled"
                checked={false}
                disabled
                onCheckedChange={() => {}}
                aria-label="Disabled"
              />,
            ],
          },
        ]}
      />
    </ThemePair>
  ),
};

export const Phone: Story = {
  render: () => (
    <ThemePair>
      <PhoneWidth>
        <ToggleDemo size="touch" />
      </PhoneWidth>
    </ThemePair>
  ),
};
