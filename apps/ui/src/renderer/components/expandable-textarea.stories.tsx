import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';

import { ExpandableTextarea } from './expandable-textarea';

function ExpandableTextareaDemo({
  initialValue = '',
  title = 'Role / system prompt',
  rows,
  maxRows,
  placeholder,
}: {
  initialValue?: string;
  title?: string;
  rows?: number;
  maxRows?: number;
  placeholder?: string;
}): React.JSX.Element {
  const [value, setValue] = useState(initialValue);
  return (
    <div className="w-96">
      <ExpandableTextarea
        value={value}
        onChange={setValue}
        title={title}
        rows={rows}
        maxRows={maxRows}
        placeholder={placeholder}
      />
    </div>
  );
}

const meta = {
  title: 'Components/ExpandableTextarea',
  component: ExpandableTextareaDemo,
} satisfies Meta<typeof ExpandableTextareaDemo>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {
  args: {
    placeholder: 'Describe how this agent should behave…',
  },
};

export const WithValue: Story = {
  args: {
    initialValue:
      'Review the diff and report findings — never edit code directly.',
  },
};

export const GrowsAndScrolls: Story = {
  args: {
    rows: 3,
    maxRows: 6,
    initialValue: Array.from(
      { length: 10 },
      (_, i) =>
        `Line ${i + 1} of a role prompt long enough to hit the field's cap.`,
    ).join('\n'),
  },
};

/** `fill`: the field takes the height of a box that draws its frame. */
export const FillsItsBox: Story = {
  render: () => (
    <div className="flex h-[164px] w-96 flex-col rounded-card bg-card shadow-[inset_0_0_0_1px_var(--border)]">
      <FillDemo />
    </div>
  ),
};

function FillDemo(): React.JSX.Element {
  const [value, setValue] = useState('');
  return (
    <div className="min-h-0 flex-1">
      <ExpandableTextarea
        fill
        value={value}
        onChange={setValue}
        title="Instructions for this run"
        ariaLabel="Instructions for this run"
        placeholder="Anything to add? Optional"
      />
    </div>
  );
}
