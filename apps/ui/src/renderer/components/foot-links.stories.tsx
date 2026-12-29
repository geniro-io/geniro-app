import type { Meta, StoryObj } from '@storybook/react-vite';

import { PhoneWidth, ThemePair } from '../__stories__/sheet';
import { FootLinks } from './foot-links';

const LINKS = [
  { key: 'dev', label: 'Dev Team', onPress: () => {} },
  { key: 'release', label: 'Release crew', onPress: () => {} },
  { key: 'docs', label: 'Docs Desk', onPress: () => {} },
];

const meta = {
  title: 'Components/FootLinks',
  component: FootLinks,
  args: { lead: 'In 3 teams:', links: LINKS },
} satisfies Meta<typeof FootLinks>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {};

/** One, two and several links, in both themes. */
export const Sheet: Story = {
  render: () => (
    <ThemePair>
      <div className="flex flex-col gap-[12px]">
        <FootLinks lead="In 1 team:" links={LINKS.slice(0, 1)} />
        <FootLinks lead="In 2 teams:" links={LINKS.slice(0, 2)} />
        <FootLinks lead="In 3 teams:" links={LINKS} />
      </div>
    </ThemePair>
  ),
};

export const Phone: Story = {
  render: () => (
    <ThemePair>
      <PhoneWidth>
        <FootLinks lead="In 3 teams:" links={LINKS} />
      </PhoneWidth>
    </ThemePair>
  ),
};
