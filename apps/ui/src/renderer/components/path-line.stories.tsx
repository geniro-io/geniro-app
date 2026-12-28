import type { Meta, StoryObj } from '@storybook/react-vite';

import { PhoneWidth, ThemePair } from '../__stories__/sheet';
import { PathLine } from './path-line';

const LONG =
  '/Users/me/Projects/clients/international-payments/reconciliation-and-reporting-service';

function Paths(): React.JSX.Element {
  return (
    <div className="flex w-[280px] flex-col gap-[8px] text-[12px] text-muted-foreground">
      <PathLine path="/Users/me/Projects/acme-api" />
      <PathLine path={LONG} />
      <PathLine path="/tmp/acme/acme-web" />
    </div>
  );
}

const meta = {
  title: 'Components/PathLine',
  component: PathLine,
  args: { path: LONG },
} satisfies Meta<typeof PathLine>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {};

export const Sheet: Story = {
  render: () => (
    <ThemePair>
      <Paths />
    </ThemePair>
  ),
};

export const Phone: Story = {
  render: () => (
    <ThemePair>
      <PhoneWidth>
        <Paths />
      </PhoneWidth>
    </ThemePair>
  ),
};
