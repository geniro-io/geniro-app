import type { Meta, StoryObj } from '@storybook/react-vite';
import { Bug, Cog, type LucideIcon, Sparkles, TrendingUp } from 'lucide-react';

import { StateGrid, ThemePair } from '../../__stories__/sheet';
import { Tag, type TagHue } from './tag';

const meta = {
  title: 'Primitives/Tag',
  component: Tag,
  args: { children: 'Current version' },
  argTypes: {
    variant: {
      control: 'select',
      options: ['neutral', 'type', 'kind', 'solid'],
    },
    hue: {
      control: 'select',
      options: ['sky', 'green', 'violet', 'caramel', 'crimson', 'neutral'],
    },
  },
} satisfies Meta<typeof Tag>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {};

const NEUTRAL: readonly (string | null)[] = ['Automatic', null, null, null];

const MEMORY_TYPES: readonly [TagHue, string][] = [
  ['sky', 'Project'],
  ['green', 'Reference'],
  ['violet', 'Feedback'],
  ['neutral', 'About you'],
];

const CHANGE_KINDS: readonly [TagHue, string, LucideIcon][] = [
  ['sky', 'New', Sparkles],
  ['green', 'Improved', TrendingUp],
  ['violet', 'Fixed', Bug],
  ['neutral', 'Internal', Cog],
];

export const AllTags: Story = {
  render: () => (
    <ThemePair>
      <StateGrid
        columns={['Neutral', 'Memory type', 'Change kind']}
        rows={[
          {
            label: 'plain',
            cells: [
              <Tag>Default setup</Tag>,
              <Tag variant="type" hue="caramel">
                Waiting
              </Tag>,
              <Tag variant="type" hue="crimson">
                Failed
              </Tag>,
            ],
          },
          {
            label: 'solid',
            cells: [<Tag variant="solid">Main</Tag>, <span />, <span />],
          },
          ...MEMORY_TYPES.map(([hue, label], index) => {
            const [kindHue, kindLabel, Icon] = CHANGE_KINDS[index]!;
            const neutral = NEUTRAL[index];
            return {
              label: hue,
              cells: [
                neutral === null ? <span /> : <Tag>{neutral}</Tag>,
                <Tag variant="type" hue={hue}>
                  {label}
                </Tag>,
                <Tag variant="kind" hue={kindHue} icon={<Icon />}>
                  {kindLabel}
                </Tag>,
              ],
            };
          }),
        ]}
      />
    </ThemePair>
  ),
};
