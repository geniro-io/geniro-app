import type { Meta, StoryObj } from '@storybook/react-vite';

import { ThemePair } from '../__stories__/sheet';
import { aTracker } from './__tests__/tracker-fixtures';
import { TrackerChip } from './tracker-chip';

const meta: Meta<typeof TrackerChip> = {
  title: 'Tasks/TrackerChip',
  component: TrackerChip,
};
export default meta;

export const States: StoryObj<typeof TrackerChip> = {
  render: () => (
    <ThemePair>
      <div className="flex max-w-[320px] flex-wrap gap-[8px] p-[16px]">
        <TrackerChip tracker={aTracker()} />
        <TrackerChip tracker={aTracker({ kind: 'jira', key: 'SHOP-88' })} />
        <TrackerChip tracker={aTracker({ missing: true })} />
        <TrackerChip tracker={aTracker()} keyOnly />
        <TrackerChip
          tracker={aTracker({
            key: 'PLATFORMINFRA-10482',
            status: { name: 'Waiting for the design review', kind: 'started' },
          })}
        />
      </div>
    </ThemePair>
  ),
};
