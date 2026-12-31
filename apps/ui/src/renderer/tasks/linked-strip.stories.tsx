import type { Meta, StoryObj } from '@storybook/react-vite';

import { ThemePair } from '../__stories__/sheet';
import { LinkedStrip } from './linked-strip';

const meta: Meta<typeof LinkedStrip> = {
  title: 'Tasks/LinkedStrip',
  component: LinkedStrip,
};
export default meta;

const readAt = new Date(Date.now() - 2 * 60 * 60_000).toISOString();

export const States: StoryObj<typeof LinkedStrip> = {
  render: () => (
    <ThemePair>
      <LinkedStrip
        count={3}
        oldestReadAt={readAt}
        busy={false}
        onRefresh={() => undefined}
      />
      <LinkedStrip
        count={63}
        oldestReadAt={readAt}
        busy
        onRefresh={() => undefined}
      />
    </ThemePair>
  ),
};
