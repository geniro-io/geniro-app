import type { Meta, StoryObj } from '@storybook/react-vite';

import { MarkdownContent } from './markdown-content';

const AGENT = `The key now derives from the order id and the attempt group, so a retry reuses it.

- \`retry-worker.ts\` builds the key once per group;
- \`payment-attempts.repo.ts\` stores it with the first attempt;
- details are in [PR #482](https://github.com/geniro-io/geniro-app/pull/482).

\`\`\`ts
const key = \`\${order.id}:\${attempt.group}\`; // stable across retries
\`\`\``;

const meta = {
  title: 'Chats/MarkdownContent',
  component: MarkdownContent,
  args: { content: AGENT },
  decorators: [
    (story) => (
      <div className="w-[720px] bg-background p-5">
        <div className="flex w-full flex-col gap-3">{story()}</div>
      </div>
    ),
  ],
} satisfies Meta<typeof MarkdownContent>;

export default meta;
type Story = StoryObj<typeof meta>;

export const AgentMessage: Story = {};
