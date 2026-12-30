import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';

import { ThemePair } from '../__stories__/sheet';
import { NearPane, useNear } from './when-near';

function Part({ index }: { index: number }): React.JSX.Element {
  const { ref, near } = useNear();
  return (
    <li
      ref={ref}
      className="flex h-[28px] items-center border-b border-border text-[12.5px]">
      {near ? `Part ${index + 1}` : null}
    </li>
  );
}

function Demo(): React.JSX.Element {
  const [pane, setPane] = useState<HTMLUListElement | null>(null);
  return (
    <ul ref={setPane} className="h-[180px] w-[248px] overflow-y-auto">
      <NearPane pane={pane}>
        {Array.from({ length: 1000 }, (_, index) => (
          <Part key={index} index={index} />
        ))}
      </NearPane>
    </ul>
  );
}

const meta = {
  title: 'Components/NearPane',
  component: NearPane,
  args: { pane: null, children: null },
} satisfies Meta<typeof NearPane>;

export default meta;
type Story = StoryObj<typeof meta>;

/** A thousand parts, drawn one pane ahead of the scroll. */
export const LongList: Story = {
  render: () => (
    <ThemePair surface="side">
      <Demo />
    </ThemePair>
  ),
};
