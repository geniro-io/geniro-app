import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';

import { ThemePair } from '../__stories__/sheet';
import { SplitButton } from './split-button';
import type { MenuGroup } from './ui/menu';

const SAVE_TARGETS: MenuGroup[] = [
  {
    items: [
      { value: 'memory', label: 'Save to memory' },
      { value: 'instructions', label: 'Save to instructions' },
    ],
  },
];

const SAVE_LABELS: Record<string, string> = {
  memory: 'Save to memory',
  instructions: 'Save to instructions',
};

function SaveSplit({
  variant = 'default',
}: {
  variant?: 'default' | 'secondary';
}): React.JSX.Element {
  const [target, setTarget] = useState('memory');
  return (
    <SplitButton
      variant={variant}
      groups={SAVE_TARGETS}
      value={target}
      menuLabel="Choose where to save"
      onClick={() => {}}
      onSelect={setTarget}>
      {SAVE_LABELS[target]}
    </SplitButton>
  );
}

const meta = {
  title: 'Components/SplitButton',
  component: SplitButton,
  args: {
    children: 'Save to memory',
    groups: SAVE_TARGETS,
    value: 'memory',
    menuLabel: 'Choose where to save',
    onClick: () => {},
    onSelect: () => {},
  },
} satisfies Meta<typeof SplitButton>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {
  render: () => <SaveSplit />,
};

/** The labelled half while its press is on its way: the spinner stands over the label, the width stays, the menu half is held. */
export const Busy: Story = {
  args: { busy: true },
};

/** The secondary split button as the sheet draws it, and the default one, in both themes. */
export const Sheet: Story = {
  render: () => (
    <ThemePair>
      <div className="flex flex-col items-start gap-3">
        <SaveSplit variant="secondary" />
        <SaveSplit />
      </div>
    </ThemePair>
  ),
};
