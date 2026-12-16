import type { Meta, StoryObj } from '@storybook/react-vite';

import { AnswerBlock } from './answer-block';
import { MarkedAnswersContext } from './answer-mark';
import { MarkdownContent } from './markdown-content';
import { MESSAGE_TEXT_CLASS, MessageBubble } from './message-bubble';

const SHORT =
  'The rule is saved in the project instructions (revision 38). The builder goes on with the task.';

const LONG = `The export matches the ledger except for two March invoices.

| Invoice | Export | Ledger |
| --- | --- | --- |
| INV-1042 | $1,200.00 | $1,020.00 |
| INV-1077 | $310.00 | missing |

Run this to see both rows:

\`\`\`sql
select id, total from invoices where id in ('INV-1042', 'INV-1077');
\`\`\`

1. INV-1042 was typed with two digits swapped.
2. INV-1077 never reached the ledger.`;

const meta = {
  title: 'Chats/AnswerBlock',
  component: AnswerBlock,
  args: { itemId: 'answer', children: null },
  decorators: [
    (story) => (
      <MarkedAnswersContext.Provider value={new Set(['answer'])}>
        <div className="w-[720px] max-w-full bg-background p-5">
          <MessageBubble variant="assistant">{story()}</MessageBubble>
        </div>
      </MarkedAnswersContext.Provider>
    ),
  ],
} satisfies Meta<typeof AnswerBlock>;

export default meta;
type Story = StoryObj<typeof meta>;

export const ShortAnswer: Story = {
  args: {
    children: (
      <MarkdownContent content={SHORT} className={MESSAGE_TEXT_CLASS} />
    ),
  },
};

export const TableAndCode: Story = {
  args: {
    children: <MarkdownContent content={LONG} className={MESSAGE_TEXT_CLASS} />,
  },
};

export const OrdinaryMessage: Story = {
  args: {
    itemId: 'other',
    children: (
      <MarkdownContent content={SHORT} className={MESSAGE_TEXT_CLASS} />
    ),
  },
};
