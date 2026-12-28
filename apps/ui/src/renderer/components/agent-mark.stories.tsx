import type { Meta, StoryObj } from '@storybook/react-vite';

import { ThemePair } from '../__stories__/sheet';
import { AgentMarkImage } from './agent-mark';

const square = (fill: string): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><rect width="16" height="16" rx="3" fill="${fill}"/></svg>`;

/** The daemon sends one drawing per theme; these stand-ins are no vendor's. */
const meta = {
  title: 'Components/AgentMark',
  component: AgentMarkImage,
  args: {
    mark: { light: square('black'), dark: square('white'), padded: false },
  },
} satisfies Meta<typeof AgentMarkImage>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {};

export const Sheet: Story = {
  render: (args) => (
    <ThemePair surface="block">
      <span className="flex size-[28px] items-center justify-center rounded-control bg-accent">
        <AgentMarkImage {...args} />
      </span>
    </ThemePair>
  ),
};
