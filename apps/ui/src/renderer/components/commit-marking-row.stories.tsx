import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';

import { PhoneWidth, ThemePair } from '../__stories__/sheet';
import {
  type CommitMarkingChoice,
  CommitMarkingRow,
} from './commit-marking-row';
import { ValueRows } from './ui/value-row';

const meta = {
  title: 'Components/CommitMarkingRow',
  component: CommitMarkingRow,
  args: {
    value: 'inherit',
    onChange: () => {},
    inherited: 'coauthor',
    inheritsFrom: 'app',
  },
  decorators: [
    (story) => (
      <div className="w-[680px]">
        <ValueRows>{story()}</ValueRows>
      </div>
    ),
  ],
} satisfies Meta<typeof CommitMarkingRow>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {
  render: (args) => {
    function CommitMarkingRowDemo(): React.JSX.Element {
      const [value, setValue] = useState<CommitMarkingChoice>(args.value);
      return <CommitMarkingRow {...args} value={value} onChange={setValue} />;
    }
    return <CommitMarkingRowDemo />;
  },
};

function Rows(): React.JSX.Element {
  return (
    <ValueRows>
      {(['inherit', 'off', 'coauthor', 'author'] as const).map((value) => (
        <CommitMarkingRow
          key={value}
          value={value}
          inherited="coauthor"
          inheritsFrom="app"
          onChange={() => {}}
        />
      ))}
      <CommitMarkingRow
        value="inherit"
        inherited={null}
        inheritsFrom="team"
        onChange={() => {}}
      />
    </ValueRows>
  );
}

/** Every choice, then one inheriting before the app setting is read, in both themes and at a phone's width. */
export const Sheet: Story = {
  decorators: [(story) => <>{story()}</>],
  render: () => (
    <ThemePair surface="page">
      <div className="flex w-[600px] flex-col gap-[16px]">
        <Rows />
        <PhoneWidth>
          <Rows />
        </PhoneWidth>
      </div>
    </ThemePair>
  ),
};
