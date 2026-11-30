import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';

import { PhoneWidth, ThemePair } from '../__stories__/sheet';
import { TabStrip, type TabStripTab } from './tab-strip';

type Section = 'members' | 'stages' | 'instructions';

const TABS: TabStripTab<Section>[] = [
  { id: 'members', label: 'Members', count: 3 },
  { id: 'stages', label: 'Stages', count: 2 },
  { id: 'instructions', label: 'Instructions' },
];

function TabDemo({ dense }: { dense?: boolean }): React.JSX.Element {
  const [value, setValue] = useState<Section>('members');
  return (
    <TabStrip
      dense={dense}
      tabs={TABS}
      value={value}
      onSelect={setValue}
      label="Team sections"
      idPrefix="team-sections"
    />
  );
}

const meta = {
  title: 'Components/TabStrip',
  component: TabStrip,
  args: {
    tabs: TABS,
    value: 'members',
    onSelect: () => {},
    label: 'Team sections',
    idPrefix: 'team-sections',
  },
} satisfies Meta<typeof TabStrip>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {
  render: () => <TabDemo />,
};

/** Tonal tabs with their counts, the chosen one in the chips tone. */
export const Sheet: Story = {
  render: () => (
    <ThemePair>
      <TabDemo />
    </ThemePair>
  ),
};

export const Phone: Story = {
  render: () => (
    <ThemePair>
      <PhoneWidth>
        <TabDemo />
      </PhoneWidth>
    </ThemePair>
  ),
};

/** Six-pixel tab padding, for a narrow column holding five tabs. */
export const Dense: Story = {
  render: () => (
    <ThemePair>
      <TabDemo dense />
    </ThemePair>
  ),
};
