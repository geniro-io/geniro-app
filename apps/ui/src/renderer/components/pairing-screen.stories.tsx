import type { Meta, StoryObj } from '@storybook/react-vite';

import { createLiveValue } from './live-value';
import { PairingScreen, PairingView, ScannedView } from './pairing-screen';

const meta = {
  title: 'Components/PairingScreen',
  component: PairingScreen,
  args: {
    onPaired: () => undefined,
  },
} satisfies Meta<typeof PairingScreen>;

export default meta;
type Story = StoryObj<typeof meta>;

const noop = () => undefined;

/** The screen as it opens: no number yet, the button disabled. */
export const Playground: Story = {};

/** Nothing typed: the field is empty and the button is disabled. */
export const Empty: Story = {
  render: () => (
    <PairingView
      code={createLiveValue('')}
      submitting={false}
      error={null}
      onCodeChange={noop}
      onSubmit={noop}
    />
  ),
};

/** A full code: the button is enabled, the error line is reserved and empty. */
export const CodeEntered: Story = {
  render: () => (
    <PairingView
      code={createLiveValue('482913')}
      submitting={false}
      error={null}
      onCodeChange={noop}
      onSubmit={noop}
    />
  ),
};

/** The request is in flight: the button holds its width and says so. */
export const Pairing: Story = {
  render: () => (
    <PairingView
      code={createLiveValue('482913')}
      submitting
      error={null}
      onCodeChange={noop}
      onSubmit={noop}
    />
  ),
};

/** A wrong code: the field and the line under it take the failure tone; the button does not move. */
export const IncorrectCode: Story = {
  render: () => (
    <PairingView
      code={createLiveValue('482913')}
      submitting={false}
      error="Wrong or old number. Type the one on the Mac."
      onCodeChange={noop}
      onSubmit={noop}
    />
  ),
};

/** A lockout: the server's words, then when to try again. */
export const TooManyAttempts: Story = {
  render: () => (
    <PairingView
      code={createLiveValue('482913')}
      submitting={false}
      error="Too many tries. Try again in 5 minutes."
      locked
      onCodeChange={noop}
      onSubmit={noop}
    />
  ),
};

/** A scanned code on its way: nothing to type. */
export const Scanned: Story = {
  render: () => <ScannedView />,
};

/** A phone's width. */
export const PhoneWidth: Story = {
  decorators: [(story) => <div className="h-[700px] w-[390px]">{story()}</div>],
  render: () => (
    <PairingView
      code={createLiveValue('482913')}
      submitting={false}
      error={null}
      onCodeChange={noop}
      onSubmit={noop}
    />
  ),
};
