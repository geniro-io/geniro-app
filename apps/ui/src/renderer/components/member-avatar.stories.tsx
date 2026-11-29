import type { Meta, StoryObj } from '@storybook/react-vite';

import { ThemePair } from '../__stories__/sheet';
import { AvatarStack, MemberAvatar } from './member-avatar';

const TRIO = [
  { key: 'pilot', name: 'Pilot' },
  { key: 'builder', name: 'Builder' },
  { key: 'reviewer', name: 'Reviewer' },
];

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
          people={[
            { key: 'reviewer', name: 'Reviewer', working: true },
            { key: 'builder', name: 'Builder' },
          ]}
          size={28}
        />
      </div>
    </ThemePair>
  ),
};
