import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';

import { ThemePair } from '../__stories__/sheet';
import { LeadTag } from './lead-mark';
import { MemberAvatar } from './member-avatar';
import { MemberDisclosureRow } from './member-row';
import { SettingsList } from './settings-panel';
import { Tag } from './ui/tag';

const meta = {
  title: 'Components/MemberDisclosureRow',
  component: MemberDisclosureRow,
  args: {
    avatar: null,
    name: 'Mira',
    role: 'Manager — runs the work and answers the user',
  },
} satisfies Meta<typeof MemberDisclosureRow>;

export default meta;
type Story = StoryObj<typeof meta>;

function Disclosures(): React.JSX.Element {
  const [open, setOpen] = useState<string | null>('mira');
  return (
    <SettingsList className="w-[720px] overflow-hidden">
      <MemberDisclosureRow
        avatar={<MemberAvatar name="Mira" colorKey="mira" size={24} />}
        name="Mira"
        marks={<LeadTag />}
        role="Manager — runs the work and answers the user"
        run={['claude', 'fable', 'high']}
        approval={<span>Asks first</span>}
        open={open === 'mira'}
        onToggle={() => setOpen(open === 'mira' ? null : 'mira')}>
        <span className="block">Character: careful and brief</span>
        <span className="block">
          Team instructions it gets: Repository rules
        </span>
      </MemberDisclosureRow>
      <MemberDisclosureRow
        avatar={<MemberAvatar name="Legacy bot" colorKey="legacy" size={24} />}
        name="Legacy bot"
        marks={<Tag>Removed</Tag>}
        role="Triages old issues"
        gone
      />
    </SettingsList>
  );
}

/** A member row that opens in place (its panel shows what the row leaves out), and a removed member struck through. */
export const Disclosure: Story = {
  render: () => <Disclosures />,
};

function RunLines({ width }: { width: string }): React.JSX.Element {
  return (
    <SettingsList className={`overflow-hidden ${width}`}>
      <MemberDisclosureRow
        avatar={<MemberAvatar name="Mira" colorKey="mira" size={24} />}
        name="Mira"
        role="Manager — runs the work and answers the user"
        run={['Claude', 'default', 'Profile default']}
        approval={<span>Asks first</span>}
      />
      <MemberDisclosureRow
        avatar={<MemberAvatar name="Kenji" colorKey="kenji" size={24} />}
        name="Kenji"
        role="Senior Engineer — makes the change"
        run={[
          'Codex',
          'gpt-5.5-codex-max-preview',
          'xhigh',
          'Profile Work account for the platform team',
        ]}
        approval={<span>Runs without asking</span>}
      />
      <MemberDisclosureRow
        avatar={<MemberAvatar name="Tess" colorKey="tess" size={24} />}
        name="Tess"
        role="Reviewer"
        run={['Cursor']}
      />
    </SettingsList>
  );
}

/** The run line at the widths the dots must hold at: wide (the right column), 390 and 360 (the column under the role). A dot never ends or starts a wrapped line. */
export const RunLineWidths: Story = {
  render: () => (
    <ThemePair surface="page">
      <div className="flex flex-col gap-[16px]">
        <RunLines width="w-[720px]" />
        <RunLines width="w-[390px]" />
        <RunLines width="w-[360px]" />
      </div>
    </ThemePair>
  ),
};
