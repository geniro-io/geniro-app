import type { Meta, StoryObj } from '@storybook/react-vite';

import { ThemePair } from '../../__stories__/sheet';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from './card';

const meta = {
  title: 'Primitives/Card',
  component: Card,
  args: {
    className: 'w-[320px]',
    children: null,
  },
} satisfies Meta<typeof Card>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {
  render: (args) => (
    <Card {...args}>
      <CardHeader>
        <CardTitle>Memory</CardTitle>
        <CardDescription>What agents keep between chats.</CardDescription>
      </CardHeader>
      <CardContent>
        <p className="text-[13px] text-muted-foreground">
          Twelve entries are searchable in every chat.
        </p>
      </CardContent>
    </Card>
  ),
};

/** The block: a card surface with its title, its description and its content. */
export const Sheet: Story = {
  render: () => (
    <ThemePair>
      <Card className="w-[320px]">
        <CardHeader>
          <CardTitle>Memory</CardTitle>
          <CardDescription>What agents keep between chats.</CardDescription>
        </CardHeader>
        <CardContent>
          <p className="text-[13px] text-muted-foreground">
            Twelve entries are searchable in every chat.
          </p>
        </CardContent>
      </Card>
    </ThemePair>
  ),
};
