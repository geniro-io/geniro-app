import type { Meta, StoryObj } from '@storybook/react-vite';
import { BookOpen, ServerCog, Zap } from 'lucide-react';

import { PhoneWidth, ThemePair } from '../../__stories__/sheet';
import { MemberInputField } from '../../teams/member-fields';
import { HelpHint } from '../help-hint';
import { Switch } from './switch';
import {
  ValueRow,
  ValueRowControl,
  ValueRowField,
  ValueRows,
} from './value-row';

function Rows(): React.JSX.Element {
  return (
    <ValueRows>
      <ValueRow label="Instructions" icon={<BookOpen />} value="6 blocks" />
      <ValueRow
        label="Tools"
        icon={<ServerCog />}
        value="A very long value that gives way to its label and is cut at the end of the row"
      />
      <ValueRow label="Model" value="Opus 5.6 · high" ink opens="menu" />
      <ValueRow
        label="Role"
        text="Runs the work, answers the user and hands each piece to the member who does it best."
      />
      <ValueRowControl label="Own worktree" icon={<Zap />} htmlFor="worktree">
        <Switch id="worktree" checked onCheckedChange={() => {}} />
      </ValueRowControl>
      <ValueRowField
        label="Email on commits"
        htmlFor="commit-email"
        hint={
          <HelpHint subject="Email on commits" reach="past">
            Its commits carry this address.
          </HelpHint>
        }>
        <MemberInputField
          id="commit-email"
          value="not an address"
          pending={null}
          problem={() => 'Not an address'}
          onCommit={() => {}}
        />
      </ValueRowField>
    </ValueRows>
  );
}

const meta = {
  title: 'Primitives/ValueRow',
  component: ValueRow,
  args: { label: 'Instructions', value: '6 blocks' },
  decorators: [
    (story) => (
      <div className="w-[680px]">
        <ValueRows>{story()}</ValueRows>
      </div>
    ),
  ],
} satisfies Meta<typeof ValueRow>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {};

/** A page row, a long value cut, a menu row in ink, a row with text, a switch and a field; at a phone's width too. */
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
