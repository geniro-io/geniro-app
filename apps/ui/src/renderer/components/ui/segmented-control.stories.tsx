import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';

import { PhoneWidth, ThemePair } from '../../__stories__/sheet';
import { SegmentedControl } from './segmented-control';

type Theme = 'system' | 'light' | 'dark';

const THEMES: { id: Theme; label: string }[] = [
  { id: 'system', label: 'System' },
  { id: 'light', label: 'Light' },
  { id: 'dark', label: 'Dark' },
];

function ThemeChoice({
  size,
}: {
  size?: 'default' | 'touch';
}): React.JSX.Element {
  const [value, setValue] = useState<Theme>('dark');
  return (
    <SegmentedControl
      ariaLabel="Theme"
      options={THEMES}
      value={value}
      onSelect={setValue}
      size={size}
    />
  );
}

const meta = {
  title: 'Primitives/SegmentedControl',
  component: SegmentedControl,
  args: {
    ariaLabel: 'Theme',
    options: THEMES,
    value: 'dark',
    onSelect: () => {},
  },
} satisfies Meta<typeof SegmentedControl>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {
  render: () => <ThemeChoice />,
};

/** System, Light and Dark, with Dark chosen, in both themes. */
export const Sheet: Story = {
  render: () => (
    <ThemePair>
      <ThemeChoice />
    </ThemePair>
  ),
};

export const Phone: Story = {
  render: () => (
    <ThemePair>
      <PhoneWidth>
        <ThemeChoice size="touch" />
      </PhoneWidth>
    </ThemePair>
  ),
};
