import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';

import { LessonsGroup } from './lessons-group';
import type { LessonsChoice } from './lessons-row';

const meta = {
  title: 'Components/LessonsGroup',
  component: LessonsGroup,
  args: {
    value: 'inherit',
    onChange: () => {},
    appMode: 'auto',
    inheritsFrom: 'app',
  },
  decorators: [(story) => <div className="w-[680px]">{story()}</div>],
} satisfies Meta<typeof LessonsGroup>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {
  render: (args) => {
    function LessonsGroupDemo(): React.JSX.Element {
      const [value, setValue] = useState<LessonsChoice>('inherit');
      return <LessonsGroup {...args} value={value} onChange={setValue} />;
    }
    return <LessonsGroupDemo />;
  },
};

export const OnAProject: Story = { args: { value: 'on' } };

export const OnATeam: Story = { args: { inheritsFrom: 'project' } };

export const LockedByTheAppSetting: Story = { args: { appMode: 'off' } };
