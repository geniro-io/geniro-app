import type { Meta, StoryObj } from '@storybook/react-vite';

import { StateGrid, ThemePair } from '../__stories__/sheet';
import { SecretField } from './secret-field';

const meta = {
  title: 'Components/SecretField',
  component: SecretField,
  args: {
    id: 'secret-demo',
    'aria-label': 'Key',
    placeholder: 'Paste the key',
  },
} satisfies Meta<typeof SecretField>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {};

export const Filled: Story = { args: { defaultValue: 'sk-demo-0000' } };

export const WithoutCaption: Story = { args: { caption: null } };

export const States: Story = {
  render: () => (
    <ThemePair>
      <StateGrid
        columns={['Rest', 'Invalid', 'Disabled']}
        rows={[
          {
            label: 'Secret',
            cells: [
              <SecretField id="secret-rest" aria-label="Rest" />,
              <SecretField
                id="secret-invalid"
                aria-label="Invalid"
                aria-invalid
              />,
              <SecretField
                id="secret-disabled"
                aria-label="Disabled"
                disabled
              />,
            ],
          },
        ]}
      />
    </ThemePair>
  ),
};
