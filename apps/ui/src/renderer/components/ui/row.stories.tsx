import type { Meta, StoryObj } from '@storybook/react-vite';
import { FolderOpen } from 'lucide-react';

import { ThemePair } from '../../__stories__/sheet';
import { Button } from './button';
import { Row, RowText } from './row';

const LONG_TEXT =
  'Keep the search index for every project folder on this Mac, including the ones archived last year';

function RowSample({ width }: { width: number }): React.JSX.Element {
  return (
    <Row className="rounded-card bg-card px-3 py-2.5" style={{ width }}>
      <FolderOpen
        aria-hidden="true"
        className="size-4 shrink-0 text-muted-foreground"
      />
      <RowText className="type-body">{LONG_TEXT}</RowText>
      <span className="shrink-0 text-xs text-attention">Not signed in</span>
      <Button variant="secondary">Sign in</Button>
    </Row>
  );
}

const meta = {
  title: 'Primitives/Row',
  component: Row,
  args: { children: null },
} satisfies Meta<typeof Row>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {
  render: () => <RowSample width={420} />,
};

/** The icon, a long text that truncates, a state word and a button on one line, at 420px and at 260px. */
export const Sheet: Story = {
  render: () => (
    <ThemePair>
      <div className="flex flex-col gap-3">
        <RowSample width={420} />
        <RowSample width={260} />
      </div>
    </ThemePair>
  ),
};

/** `wrapOnPhone`: one line cut with an ellipsis on a desktop; below `sm` (a phone-width viewport) the text wraps instead. */
export const WrapOnPhone: Story = {
  render: () => (
    <Row className="rounded-card bg-card px-3 py-2.5" style={{ width: 340 }}>
      <RowText wrapOnPhone className="type-body">
        {LONG_TEXT}
      </RowText>
      <span className="shrink-0 text-xs text-attention">Not signed in</span>
    </Row>
  ),
};

/** `stackOnPhone`: the button sits beside the text on a desktop; below `sm` (a phone-width viewport) it drops under the text. */
export const StackOnPhone: Story = {
  render: () => (
    <Row
      className="rounded-card bg-card px-3 py-2.5"
      stackOnPhone
      style={{ width: 340 }}>
      <span className="flex min-w-0 flex-1 flex-col">
        <RowText wrapOnPhone className="type-body">
          {LONG_TEXT}
        </RowText>
      </span>
      <Button variant="outline" size="sm" className="shrink-0">
        Move to Geniro
      </Button>
    </Row>
  ),
};
