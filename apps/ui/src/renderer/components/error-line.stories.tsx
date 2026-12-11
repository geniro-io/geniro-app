import type { Meta, StoryObj } from '@storybook/react-vite';
import { useEffect, useRef } from 'react';

import { ThemePair } from '../__stories__/sheet';
import { ErrorLine } from './error-line';

const SHORT = 'linear is already in your list';
const LONG =
  "Can't be moved: the file ~/.claude.json could not be written because another program holds a lock on it. Geniro keeps the server in its own list until the file is free.";

function OpenOnMount({ text }: { text: string }): React.JSX.Element {
  const wrapper = useRef<HTMLDivElement>(null);
  useEffect(() => {
    wrapper.current?.querySelector<HTMLButtonElement>('button')?.click();
  }, []);
  return (
    <div ref={wrapper} className="h-[130px] w-[300px]">
      <ErrorLine text={text} />
    </div>
  );
}

const meta = {
  title: 'Components/ErrorLine',
  component: ErrorLine,
  args: {
    text: LONG,
  },
} satisfies Meta<typeof ErrorLine>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {
  render: (args) => (
    <div className="w-[300px]">
      <ErrorLine {...args} />
    </div>
  ),
};

/** Two errors in both themes: one that fits its line, and one cut to it with Details. */
export const Sheet: Story = {
  render: () => (
    <ThemePair>
      <div className="flex w-[300px] flex-col gap-[8px]">
        <ErrorLine text={SHORT} />
        <ErrorLine text={LONG} />
      </div>
    </ThemePair>
  ),
};

/** A cut error with its Details open, as a press leaves it. */
export const Open: Story = {
  render: () => (
    <ThemePair>
      <OpenOnMount text={LONG} />
    </ThemePair>
  ),
};
