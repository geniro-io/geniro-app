import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';

import { PhoneWidth, ThemePair } from '../__stories__/sheet';
import {
  type CommitMarkingChoice,
  CommitMarkingGroup,
} from './commit-marking-group';

const meta = {
  title: 'Components/CommitMarkingGroup',
  component: CommitMarkingGroup,
  args: {
    value: 'inherit',
    onChange: () => {},
    appMode: 'coauthor',
    inheritsFrom: 'app',
  },
  decorators: [(story) => <div className="w-[680px]">{story()}</div>],
} satisfies Meta<typeof CommitMarkingGroup>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {
  render: (args) => {
    function CommitMarkingGroupDemo(): React.JSX.Element {
      const [value, setValue] = useState<CommitMarkingChoice>(args.value);
      return <CommitMarkingGroup {...args} value={value} onChange={setValue} />;
    }
    return <CommitMarkingGroupDemo />;
  },
};

/** Every choice of a team's group, then a project's inheriting one, in both themes and at a phone's width. */
export const Sheet: Story = {
  render: () => (
    <ThemePair>
      <div className="flex w-[600px] flex-col gap-[16px]">
        {(['inherit', 'off', 'coauthor', 'author'] as const).map((value) => (
          <CommitMarkingGroup
            key={value}
            value={value}
            appMode="coauthor"
            inheritsFrom="app"
            onChange={() => {}}
          />
        ))}
        <CommitMarkingGroup
          value="inherit"
          appMode="off"
          inheritsFrom="team"
          onChange={() => {}}
        />
        <PhoneWidth>
          <CommitMarkingGroup
            value="author"
            appMode="coauthor"
            inheritsFrom="app"
            onChange={() => {}}
          />
        </PhoneWidth>
      </div>
    </ThemePair>
  ),
};

export const OnAProject: Story = {
  args: { value: 'inherit', inheritsFrom: 'team', appMode: 'author' },
};

export const BeforeTheAppSettingIsRead: Story = { args: { appMode: null } };
