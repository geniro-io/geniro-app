import type { Meta, StoryObj } from '@storybook/react-vite';

import { ThemePair } from '../__stories__/sheet';
import { HelpHint } from './help-hint';
import { KpiTile } from './kpi-tile';

const meta = {
  title: 'Components/KpiTile',
  component: KpiTile,
  args: { caption: 'Runs', value: '23' },
} satisfies Meta<typeof KpiTile>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Measured: Story = {};

/** The Usage page's leading figures: one height, the picked one a tone, a "?" in the corner. */
export const Hero: Story = {
  render: () => (
    <ThemePair surface="page">
      <div className="grid w-[880px] grid-cols-4 gap-[10px]">
        <KpiTile
          caption="Spent"
          value="$412.60"
          sub="$13.75 a day"
          selected
          onSelect={() => {}}
        />
        <KpiTile
          caption="Worked"
          value="61h 20m"
          sub="34m a chat"
          help={
            <HelpHint subject="Worked" align="end">
              Mean working time per chat.
            </HelpHint>
          }
          onSelect={() => {}}
        />
        <KpiTile
          caption="Chats"
          value="108"
          sub="3.6 a day"
          onSelect={() => {}}
        />
        <KpiTile
          caption="Pull requests"
          value="47"
          sub="+4,812 −1,907 lines"
          onSelect={() => {}}
        />
      </div>
    </ThemePair>
  ),
};

/** Not measured with its reason, a measured zero, and the loading box. */
export const HeroStates: Story = {
  render: () => (
    <ThemePair surface="page">
      <div className="grid w-[460px] grid-cols-2 gap-[10px]">
        <KpiTile
          caption="Spent"
          value={null}
          reason="cursor reported no cost"
        />
        <KpiTile caption="Chats" value="0" sub="nothing ran today" />
        <KpiTile caption="Worked" value="" loading />
        <KpiTile caption="Pull requests" value="" loading />
      </div>
    </ThemePair>
  ),
};
