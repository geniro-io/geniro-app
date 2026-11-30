import type { Meta, StoryObj } from '@storybook/react-vite';

import { ThemePair } from '../__stories__/sheet';
import { AvatarStack, MemberAvatar } from './member-avatar';

const PILOT = {
  key: 'pilot',
  name: 'Pilot',
  avatar: { kind: 'initials', tone: 'avatar-1' },
} as const;
const BUILDER = {
  key: 'builder',
  name: 'Builder',
  avatar: { kind: 'initials', tone: 'avatar-2' },
} as const;
const REVIEWER = {
  key: 'reviewer',
  name: 'Reviewer',
  avatar: { kind: 'initials', tone: 'avatar-3' },
} as const;

const TRIO = [PILOT, BUILDER, REVIEWER];

const meta = {
  title: 'Components/MemberAvatar',
  component: MemberAvatar,
  args: { name: 'Pilot', size: 24 },
} satisfies Meta<typeof MemberAvatar>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {};

/** A stack of three at 20, the three sizes, and one member working. */
export const Sheet: Story = {
  render: () => (
    <ThemePair>
      <div className="flex flex-col gap-3">
        <AvatarStack people={TRIO} size={20} />
        <div className="flex items-center gap-2">
          <MemberAvatar name="Pilot" size={20} />
          <MemberAvatar name="Pilot" size={28} />
          <MemberAvatar name="Pilot" size={40} />
        </div>
        <AvatarStack
          people={[{ ...REVIEWER, working: true }, BUILDER]}
          size={28}
        />
      </div>
    </ThemePair>
  ),
};
