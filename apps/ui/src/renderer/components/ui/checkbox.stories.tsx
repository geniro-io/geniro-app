import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';

import { ThemePair } from '../../__stories__/sheet';
import { Checkbox, Radio } from './checkbox';

function CheckboxDemo(): React.JSX.Element {
  const [checked, setChecked] = useState(true);
  return (
    <Checkbox
      checked={checked}
      onCheckedChange={setChecked}
      label="Extract lessons"
    />
  );
}

const meta = {
  title: 'Primitives/Checkbox',
  component: Checkbox,
  args: {
    checked: true,
    onCheckedChange: () => {},
    label: 'Extract lessons',
  },
} satisfies Meta<typeof Checkbox>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {
  render: () => <CheckboxDemo />,
};

/** A second, muted line under the label; a press anywhere on either toggles. */
export const WithDescription: Story = {
  render: () => (
    <ThemePair>
      <div className="flex w-[320px] flex-col gap-3">
        <Checkbox
          checked
          onCheckedChange={() => {}}
          label="Extract lessons first"
          description="Usually ~$0.13 and ~2m on Haiku 5.5"
        />
        <Checkbox
          checked={false}
          disabled
          onCheckedChange={() => {}}
          label="Extract lessons first"
          description="Usually ~$0.13 and ~2m on Haiku 5.5"
        />
      </div>
    </ThemePair>
  ),
};

/** The one-of-these radios and the as-many-as-apply checkboxes, with a disabled one of each. */
export const Sheet: Story = {
  render: () => (
    <ThemePair>
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <Radio checked onSelect={() => {}} label="Build with AI" />
          <Radio checked={false} onSelect={() => {}} label="Start empty" />
          <Radio
            checked={false}
            disabled
            onSelect={() => {}}
            label="Start empty"
          />
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <Checkbox
            checked
            onCheckedChange={() => {}}
            label="Extract lessons"
          />
          <Checkbox
            checked={false}
            onCheckedChange={() => {}}
            label="Tick shown"
          />
          <Checkbox
            checked
            disabled
            onCheckedChange={() => {}}
            label="Extract lessons"
          />
        </div>
      </div>
    </ThemePair>
  ),
};
