import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';

import { ApprovalCard } from './approval-card';
import { ClosedAnswer } from './closed-answer';
import { AnswerRefusalContext } from './use-question-answers';

const QUESTIONS = [
  {
    header: 'Fix',
    question: 'Which fix should land first?',
    options: [
      { label: 'Clear the stale session' },
      { label: 'Follow the return address' },
    ],
  },
];

/** Type or pick an answer, then close the question. */
function ClosableQuestion({ slow }: { slow: boolean }): React.JSX.Element {
  const [closed, setClosed] = useState(false);
  return (
    <div className="flex flex-col gap-3">
      <ApprovalCard
        requester="claude"
        toolName="AskUserQuestion"
        input={{}}
        questions={QUESTIONS}
        runId="story-closed-answer"
        requestId={slow ? 'slow' : 'quick'}
        verdict={null}
        expired={closed}
        onRespond={() => setClosed(true)}
        onSendAsMessage={() =>
          slow
            ? new Promise((resolve) => {
                setTimeout(resolve, 2000);
              })
            : undefined
        }
      />
      <button type="button" onClick={() => setClosed(!closed)}>
        {closed ? 'Ask it again' : 'Close the question'}
      </button>
    </div>
  );
}

const meta = {
  title: 'Chats/ClosedAnswer',
  component: ClosedAnswer,
  args: { questions: [], runId: null, requestId: null },
  decorators: [
    (story) => (
      <div className="w-full max-w-[560px] bg-background p-4">{story()}</div>
    ),
  ],
} satisfies Meta<typeof ClosedAnswer>;

export default meta;
type Story = StoryObj<typeof meta>;

export const IntoItsOwnThread: Story = {
  render: () => <ClosableQuestion slow={false} />,
};

export const IntoAnotherThread: Story = {
  render: () => <ClosableQuestion slow />,
};

/** The question closed while the answer was on its way. */
export const Refused: Story = {
  render: () => (
    <AnswerRefusalContext.Provider
      value={{
        reason: 'Not sent: this question is no longer open',
        closed: true,
        forget: () => undefined,
      }}>
      <ClosableQuestion slow={false} />
    </AnswerRefusalContext.Provider>
  ),
};
