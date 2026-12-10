import type { Meta, StoryObj } from '@storybook/react-vite';

import { PhoneWidth, StateGrid, ThemePair } from '../__stories__/sheet';
import { AccountCaption } from './account-caption';

const meta = {
  title: 'Components/AccountCaption',
  component: AccountCaption,
  args: {
    account: {
      email: 'sergey@example.com',
      organization: null,
      plan: 'Max 5x',
    },
  },
} satisfies Meta<typeof AccountCaption>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {};

const STATES = [
  {
    label: 'Personal plan',
    account: {
      email: 'sergey@example.com',
      organization: null,
      plan: 'Max 5x',
    },
  },
  {
    label: 'Team',
    account: {
      email: 's.razumovsky@corp.example',
      organization: 'Corp Labs',
      plan: 'Team',
    },
  },
  {
    label: 'Method only',
    account: { email: null, organization: null, plan: 'ChatGPT' },
  },
  {
    label: 'Long',
    account: {
      email:
        'alexandra.konstantinopolskaya@a-very-long-company-domain-name.example',
      organization: 'A Very Long Organization Name Engineering',
      plan: 'Enterprise',
    },
  },
] as const;

export const AllStates: Story = {
  render: () => (
    <ThemePair>
      <StateGrid
        columns={['Caption']}
        rows={STATES.map(({ label, account }) => ({
          label,
          cells: [
            <div className="w-[260px]">
              <AccountCaption account={account} />
            </div>,
          ],
        }))}
      />
    </ThemePair>
  ),
};

export const Phone: Story = {
  render: () => (
    <PhoneWidth>
      <AccountCaption account={STATES[3].account} />
    </PhoneWidth>
  ),
};
