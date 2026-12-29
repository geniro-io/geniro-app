import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';

import { type LessonsChoice, LessonsRow } from './lessons-row';

const meta = {
  title: 'Components/LessonsRow',
  component: LessonsRow,
  args: {
    value: 'inherit',
    onChange: () => {},
    appMode: 'auto',
    inheritsFrom: 'app',
  },
  decorators: [(story) => <div className="w-[680px]">{story()}</div>],
} satisfies Meta<typeof LessonsRow>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {
  render: (args) => {
    function LessonsRowDemo(): React.JSX.Element {
      const [value, setValue] = useState<LessonsChoice>('inherit');
      return <LessonsRow {...args} value={value} onChange={setValue} />;
    }
    return <LessonsRowDemo />;
  },
};

export const OnAProject: Story = { args: { value: 'on' } };

export const OnATeam: Story = { args: { inheritsFrom: 'project' } };

export const LockedByTheAppSetting: Story = { args: { appMode: 'off' } };
