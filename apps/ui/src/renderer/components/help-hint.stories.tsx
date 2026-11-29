import type { Meta, StoryObj } from '@storybook/react-vite';
import { useEffect, useRef } from 'react';

import { ThemePair } from '../__stories__/sheet';
import { HelpHint, HelpHintPart } from './help-hint';

const SUBJECT = 'Agents kept running at once';
const BODY =
  'How many idle agents stay loaded. More means a faster next turn and more memory in use.';

function Explained(): React.JSX.Element {
  return (
    <div className="flex items-center gap-2">
      <span className="text-[13px] font-medium">{SUBJECT}</span>
      <HelpHint subject={SUBJECT}>
        <HelpHintPart title={SUBJECT}>{BODY}</HelpHintPart>
      </HelpHint>
    </div>
  );
}

function OpenOnMount(): React.JSX.Element {
  const wrapper = useRef<HTMLDivElement>(null);
  useEffect(() => {
    wrapper.current?.querySelector<HTMLButtonElement>('button')?.click();
  }, []);
  return (
    <div ref={wrapper}>
      <Explained />
    </div>
  );
}

const meta = {
  title: 'Components/HelpHint',
  component: HelpHint,
  args: {
    subject: SUBJECT,
    children: null,
  },
} satisfies Meta<typeof HelpHint>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {
  render: () => <Explained />,
};

/** The "?" beside a label, closed, in both themes. */
export const Sheet: Story = {
  render: () => (
    <ThemePair>
      <Explained />
    </ThemePair>
  ),
};

/**
 * The same "?" with its explanation open: it opens on mount, as a press would.
 * The room below the label keeps the panel inside its theme's pane.
 */
export const Open: Story = {
  render: () => (
    <ThemePair>
      <div className="h-[130px] w-[470px]">
        <OpenOnMount />
      </div>
    </ThemePair>
  ),
};
