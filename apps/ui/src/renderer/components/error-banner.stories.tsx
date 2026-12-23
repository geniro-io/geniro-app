import type { Meta, StoryObj } from '@storybook/react-vite';

import { ThemePair } from '../__stories__/sheet';
import { ErrorBanner } from './error-banner';
import { Button } from './ui/button';

const noop = (): void => undefined;

const RETRY = (
  <Button type="button" variant="secondary" size="sm">
    Retry
  </Button>
);

const meta = {
  title: 'Components/ErrorBanner',
  component: ErrorBanner,
  args: {
    message: 'Could not load the team.',
    onDismiss: noop,
  },
  decorators: [(story) => <div className="w-[420px]">{story()}</div>],
} satisfies Meta<typeof ErrorBanner>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {};

export const WithAction: Story = {
  args: {
    message: 'This directory is already used by another worktree.',
    action: (
      <Button type="button" variant="secondary" size="sm">
        Use that worktree
      </Button>
    ),
  },
};

export const Warning: Story = {
  args: {
    tone: 'warning',
    message:
      'This branch has uncommitted changes — switch anyway, or pull first.',
  },
};

export const WarningWithAction: Story = {
  args: {
    tone: 'warning',
    message: 'This team changed in another window. Reload to see it.',
    action: (
      <Button type="button" variant="secondary" size="sm">
        Reload
      </Button>
    ),
  },
};

/** It goes only with an answer to it, so it has no close button. */
export const WithoutDismiss: Story = {
  args: {
    message:
      'Couldn’t finish the text. The recording is kept; discarding it leaves the message as it is.',
    action: RETRY,
    onDismiss: undefined,
  },
};

/** The message wraps inside the strip; the glyph and the controls stay on its first line. */
export const LongMessage: Story = {
  args: {
    message:
      'daemon POST /v1/chats/run-42/messages failed (409): RUN_ARCHIVED — this chat has been archived and no longer accepts new messages until it is restored',
    action: RETRY,
  },
};

/** A slash command moves to the next line whole instead of splitting at its hyphen. */
export const WithCommand: Story = {
  decorators: [(story) => <div className="w-[300px]">{story()}</div>],
  args: {
    message:
      'Geniro sets Grok’s approval mode, so /always-approve is not passed to Grok. Change the mode with Geniro’s approval chip instead.',
  },
};

export const LongWarning: Story = {
  args: {
    tone: 'warning',
    message:
      'This branch has uncommitted changes in four files that the switch would overwrite — commit or stash them, switch anyway, or pull the newer commits first.',
    action: (
      <Button type="button" variant="secondary" size="sm">
        Pull first
      </Button>
    ),
  },
};

/** A plain sentence with the technical text one press away. */
export const WithDetail: Story = {
  args: {
    size: 'sm',
    message:
      "Couldn't reach Geniro to send this message. It's still in the box.",
    detail:
      'FetchError: The request failed and the interceptors did not return an alternative response',
    action: RETRY,
  },
};

/** A notice inside another control: the composer's cache warning. */
export const Compact: Story = {
  args: {
    size: 'sm',
    message: 'The message was not sent: the chat is archived.',
  },
};

export const CompactWarning: Story = {
  args: {
    tone: 'warning',
    size: 'sm',
    announce: 'status',
    message:
      'Prompt cache expired 3m ago — the next message re-caches ~794k tokens at full price. On extra usage the cache lasts only 5 minutes.',
  },
};

export const BothThemes: Story = {
  render: () => (
    <ThemePair surface="block">
      <div className="flex w-[420px] flex-col gap-2">
        <ErrorBanner message="Could not load the team." onDismiss={noop} />
        <ErrorBanner
          message="The message was not sent: the chat is archived."
          action={RETRY}
          onDismiss={noop}
        />
        <ErrorBanner
          tone="warning"
          message="This team changed in another window. Reload to see it."
          onDismiss={noop}
        />
        <ErrorBanner
          tone="warning"
          message="This branch has uncommitted changes — switch anyway, or pull first."
          action={RETRY}
          onDismiss={noop}
        />
        <ErrorBanner
          size="sm"
          message="The message was not sent: the chat is archived."
          onDismiss={noop}
        />
        <ErrorBanner
          size="sm"
          tone="warning"
          message="Prompt cache expired 3m ago."
          onDismiss={noop}
        />
      </div>
    </ThemePair>
  ),
};
