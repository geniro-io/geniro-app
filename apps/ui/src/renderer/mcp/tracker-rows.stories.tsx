import type { Meta, StoryObj } from '@storybook/react-vite';

import { ThemePair } from '../__stories__/sheet';
import { TrackerRows } from './tracker-rows';

const meta: Meta<typeof TrackerRows> = {
  title: 'MCP/TrackerRows',
  component: TrackerRows,
};
export default meta;

export const States: StoryObj<typeof TrackerRows> = {
  render: () => (
    <ThemePair>
      <div className="flex flex-col gap-[24px] p-[16px]">
        {([null, 'linear'] as const).map((connecting) => (
          <ul
            key={connecting}
            className="@container/connections m-0 list-none p-0">
            <TrackerRows
              trackers={[
                { kind: 'linear', title: 'Linear', added: false },
                { kind: 'jira', title: 'Jira', added: false },
              ]}
              connecting={connecting}
              onConnect={() => undefined}
            />
          </ul>
        ))}
      </div>
    </ThemePair>
  ),
};
