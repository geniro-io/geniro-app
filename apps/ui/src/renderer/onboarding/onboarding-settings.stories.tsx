import type { Meta, StoryObj } from '@storybook/react-vite';

import { ONBOARDING_REPLIES } from '../__fixtures__/onboarding-replies';
import { OnboardingSettings } from './onboarding-settings';

const meta = {
  title: 'Onboarding/OnboardingSettings',
  component: OnboardingSettings,
  args: {
    ...ONBOARDING_REPLIES,
    enqueue: (write) => write(),
    onError: () => undefined,
  },
  decorators: [(story) => <div className="max-w-[680px]">{story()}</div>],
} satisfies Meta<typeof OnboardingSettings>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The Settings step: six groups of settings, each with its "Why?". */
export const Default: Story = {};

/** A phone-width column: the rows keep their controls under their labels. */
export const Narrow: Story = {
  decorators: [(story) => <div className="w-[390px]">{story()}</div>],
};
