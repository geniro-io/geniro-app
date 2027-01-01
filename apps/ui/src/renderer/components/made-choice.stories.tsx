import type { Meta, StoryObj } from '@storybook/react-vite';

import { PhoneWidth, StateGrid, ThemePair } from '../__stories__/sheet';
import { ErrorText } from './error-text';
import { MadeChoice, madeNotice } from './made-choice';

const meta = {
  title: 'Components/MadeChoice',
  component: MadeChoice,
  args: {
    label: '“Morning check” was already created',
    update: 'Update it',
    noun: 'schedule',
    phone: false,
    busy: null,
    onChoose: () => undefined,
  },
} satisfies Meta<typeof MadeChoice>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {};

export const States: Story = {
  render: (args) => (
    <ThemePair>
      <div className="flex flex-col gap-5">
        <ErrorText className="text-attention">
          {madeNotice('Morning check', true)}
        </ErrorText>
        <StateGrid
          columns={['Rest', 'Updating', 'Creating', 'Disabled', 'No update']}
          rows={[
            {
              label: 'Mac',
              cells: [
                <MadeChoice key="rest" {...args} />,
                <MadeChoice key="update" {...args} busy="update" />,
                <MadeChoice key="new" {...args} busy="new" />,
                <MadeChoice key="disabled" {...args} disabled />,
                <MadeChoice key="none" {...args} update={null} />,
              ],
            },
          ]}
        />
        <PhoneWidth>
          <div className="flex">
            <MadeChoice {...args} phone />
          </div>
        </PhoneWidth>
      </div>
    </ThemePair>
  ),
};
