import type { Meta, StoryObj } from '@storybook/react-vite';
import * as React from 'react';

import { ThemePair } from '../../__stories__/sheet';
import { Button } from './button';
import { Expand } from './expand';

const meta = {
  title: 'Primitives/Expand',
  component: Expand,
  args: {
    open: true,
    children: (
      <p className="type-body text-muted-foreground">
        Kept running while the agent works.
      </p>
    ),
  },
} satisfies Meta<typeof Expand>;

export default meta;
type Story = StoryObj<typeof meta>;

function ExpandDemo({
  initialOpen,
}: {
  initialOpen: boolean;
}): React.JSX.Element {
  const [open, setOpen] = React.useState(initialOpen);
  return (
    <div className="flex w-[280px] flex-col gap-2">
      <Button
        type="button"
        variant="ghost"
        aria-expanded={open}
        aria-controls="expand-demo"
        onClick={() => setOpen((value) => !value)}>
        Details
      </Button>
      <Expand open={open} id="expand-demo">
        <p className="type-body text-muted-foreground">
          Kept running while the agent works.
        </p>
      </Expand>
    </div>
  );
}

export const Playground: Story = {};

export const Sheet: Story = {
  render: () => (
    <ThemePair surface="block">
      <div className="flex flex-col gap-4">
        <ExpandDemo initialOpen={false} />
        <ExpandDemo initialOpen={true} />
      </div>
    </ThemePair>
  ),
};
