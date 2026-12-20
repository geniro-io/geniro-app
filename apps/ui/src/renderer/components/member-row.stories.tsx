import type { Meta, StoryObj } from '@storybook/react-vite';
import { TriangleAlert } from 'lucide-react';
import { useState } from 'react';

import { ThemePair } from '../__stories__/sheet';
import { LeadTag } from './lead-mark';
import { MemberAvatar } from './member-avatar';
import { MemberDisclosureRow, MemberRow } from './member-row';
import { SettingsList } from './settings-panel';
import { Tag } from './ui/tag';
import { WarnPill } from './warn-pill';

function Rows(): React.JSX.Element {
  return (
    <SettingsList className="w-[720px] overflow-hidden">
      <MemberRow
        label="Open Mira"
        onOpen={() => {}}
        avatar={<MemberAvatar name="Mira" colorKey="mira" size={28} />}
        name="Mira"
        marks={<LeadTag />}
        role="Manager — runs the work and answers the user"
        meta="claude · fable"
        size="~3.3k"
      />
      <MemberRow
        label="Open Kenji"
        onOpen={() => {}}
        avatar={<MemberAvatar name="Kenji" colorKey="kenji" size={28} />}
        name="Kenji"
        role="Senior Engineer — makes the change"
        control={
          <>
            <button
              type="button"
              className="h-control truncate rounded-control px-[8px] text-[12px] is-hover:bg-accent focus-outline">
              Claude · Sonnet · high
            </button>
            <Tag title="2 fallbacks">+2</Tag>
          </>
        }
      />
      <MemberRow
        label="Open Tess"
        onOpen={() => {}}
        selected
        avatar={<MemberAvatar name="Tess" colorKey="tess" size={28} />}
        name="Tess"
        marks={
          <WarnPill icon={<TriangleAlert className="size-[12px]" />}>
            Sign in
          </WarnPill>
        }
        role="QA — writes and runs the tests"
        meta="cursor · gpt-5"
        size="~3.1k"
      />
      <MemberRow
        label="Open Dmitri-Alexander the Third"
        onOpen={() => {}}
        avatar={<MemberAvatar name="Dmitri" colorKey="dmitri" size={28} />}
        name="Dmitri-Alexander the Third"
        role="A role that runs long enough to be cut before the model gives way to it"
        meta="codex · gpt-5-codex"
        size="~12.4k"
      />
    </SettingsList>
  );
}

const meta = {
  title: 'Components/MemberRow',
  component: MemberRow,
  args: {
    label: 'Open Mira',
    onOpen: () => {},
    avatar: null,
    name: 'Mira',
    role: 'Manager — runs the work and answers the user',
    meta: 'claude · fable',
    size: '~3.3k',
  },
} satisfies Meta<typeof MemberRow>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {
  decorators: [
    (story) => (
      <SettingsList className="w-[720px] overflow-hidden">
        {story()}
      </SettingsList>
    ),
  ],
};

/** Rows in one block: the lead, a model control with two fallbacks, a problem on the open row, a long name and role cut. */
export const Sheet: Story = {
  render: () => (
    <ThemePair surface="page">
      <Rows />
    </ThemePair>
  ),
};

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
