import type { Meta, StoryObj } from '@storybook/react-vite';

import { ThemePair } from '../__stories__/sheet';
import { SERIES } from '../stats/charts/chart-theme';
import { KpiStrip, KpiTile } from './kpi-tile';

const meta = {
  title: 'Components/KpiTile',
  component: KpiTile,
  args: { caption: 'Runs', value: '23', trend: [2, 3, 1, 4, 6, 5, 7] },
} satisfies Meta<typeof KpiTile>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Measured: Story = {};

export const NotMeasured: Story = { args: { value: null, trend: null } };

export const WithGapsAndNote: Story = {
  args: {
    caption: 'Cost',
    value: '$41.20',
    trend: [4, 6, null, 9, null, 8, 10],
    note: 'incl. $6.40 estimated',
  },
};

export const Strip: Story = {
  render: () => (
    <div className="flex w-[880px] flex-col gap-3">
      <KpiStrip>
        <KpiTile caption="Runs" value="23" trend={[2, 3, 1, 4, 6, 5, 7]} />
        <KpiTile
          caption="Cost"
          value="$32,151.92"
          trend={[4, 6, 5, 9, 7, 8, 10]}
          color={SERIES.spend}
        />
        <KpiTile caption="Turns" value="312" trend={null} />
        <KpiTile
          caption="Worked time"
          value="1627h 49m"
          trend={[1, 2, 2, 3, 2, 4]}
        />
      </KpiStrip>
      <KpiStrip columns={3}>
        <KpiTile caption="Outcomes" value="14 of 22" note="accepted" />
        <KpiTile caption="Goals achieved" value={null} />
        <KpiTile caption="Hand-offs" value={null} />
      </KpiStrip>
    </div>
  ),
};

const SPENT = [8, 20, 15, 22, 5, 6, 3, 5, 6, 24, 23, 14, 4, 4, 15, 18, 12, 13];
const TIME = [3, 9, 5, 12, 4, 8, 2, 6, 9, 11, 7, 10, 5, 8, 12, 6, 4, 9];

/** The Stats page's leading figures: one fixed height, the picked one a tone. */
export const Hero: Story = {
  render: () => (
    <ThemePair surface="page">
      <div className="grid w-[880px] grid-cols-4 gap-[10px]">
        <KpiTile
          layout="hero"
          caption="Spent"
          value="$412.60"
          sub="$13.75 a day"
          trend={SPENT}
          selected
          onSelect={() => {}}
        />
        <KpiTile
          layout="hero"
          caption="Agent time"
          value="61h 20m"
          sub="34m a thread"
          trend={TIME}
          onSelect={() => {}}
        />
        <KpiTile
          layout="hero"
          caption="Threads"
          value="108"
          sub="3.6 a day"
          trend={TIME}
          onSelect={() => {}}
        />
        <KpiTile
          layout="hero"
          caption="Pull requests"
          value="47"
          sub="1.6 a day"
          trend={[null, 1, 0, 2, null, 3, 1, 0, 4]}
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
          layout="hero"
          caption="Spent"
          value={null}
          reason="cursor reported no cost"
        />
        <KpiTile
          layout="hero"
          caption="Threads"
          value="0"
          sub="nothing ran today"
        />
        <KpiTile layout="hero" caption="Agent time" value="" loading />
        <KpiTile layout="hero" caption="Pull requests" value="" loading />
      </div>
    </ThemePair>
  ),
};

/** Outcomes with its bar as the footer, in place of the sub-figure. */
export const HeroWithFooter: Story = {
  render: () => (
    <ThemePair surface="page">
      <div className="grid w-[460px] grid-cols-2 gap-[10px]">
        <KpiTile
          layout="hero"
          caption="Outcomes"
          value="31 done"
          title="31 of 38 accepted"
          footer={
            <div className="flex h-[6px] overflow-hidden rounded-pill bg-muted">
              <span className="h-full bg-success" style={{ width: '82%' }} />
              <span className="h-full bg-hint" style={{ width: '13%' }} />
            </div>
          }
        />
        <KpiTile layout="hero" caption="Runs" value="38" sub="9 this week" />
      </div>
    </ThemePair>
  ),
};

/** The Stats page's leading figures in one block, hairlines between the tiles. */
export const DividedHero: Story = {
  render: () => (
    <ThemePair surface="page">
      <div className="w-[880px]">
        <KpiStrip divided>
          <KpiTile
            layout="hero"
            caption="Runs"
            value="38"
            sub="9 this week"
            trend={TIME}
          />
          <KpiTile
            layout="hero"
            caption="Cost"
            value="$412"
            sub="$10.84 a run"
            trend={SPENT}
          />
          <KpiTile
            layout="hero"
            caption="Worked"
            value="61h"
            sub="1h 36m a run"
            trend={TIME}
          />
          <KpiTile
            layout="hero"
            caption="Outcomes"
            value="31 done"
            trend={null}
          />
        </KpiStrip>
      </div>
    </ThemePair>
  ),
};
