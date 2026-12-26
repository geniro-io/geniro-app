import type { Meta, StoryObj } from '@storybook/react-vite';

import { ThreadAnswerCard } from './thread-answer-card';
import { ThreadOpenContext } from './thread-title';
import type { ToolPair } from './transcript-groups';

const meta: Meta<typeof ThreadAnswerCard> = {
  title: 'Chats/ThreadAnswerCard',
  component: ThreadAnswerCard,
  decorators: [
    (story) => (
      <ThreadOpenContext.Provider value={() => undefined}>
        <div className="max-w-[640px]">{story()}</div>
      </ThreadOpenContext.Provider>
    ),
  ],
};
export default meta;

type Story = StoryObj<typeof ThreadAnswerCard>;

function pairOf(result: unknown): ToolPair {
  const row = (kind: 'tool_call' | 'tool_result', payload: unknown) => ({
    id: kind,
    runId: 'manager',
    memberId: null,
    seq: 1,
    kind,
    role: null,
    payload,
    createdAt: '2026-12-26T10:00:00.000Z',
  });
  return {
    call: row('tool_call', {
      id: 'c1',
      name: 'mcp__geniro__answer_question',
      input: { thread: 't1' },
    }),
    result:
      result === null
        ? null
        : row('tool_result', { id: 'c1', result: JSON.stringify(result) }),
  };
}

const ANSWERED = {
  status: 'answered',
  thread: 't1',
  runId: 'run-1',
  title: 'Retry policy for the webhook queue',
  answer: 'Exponential',
  delivered: true,
};

export const Answered: Story = { args: { pair: pairOf(ANSWERED) } };

export const NotTakenYet: Story = {
  args: { pair: pairOf({ ...ANSWERED, delivered: false }) },
};

export const LongAnswer: Story = {
  args: {
    pair: pairOf({
      ...ANSWERED,
      answer:
        'Which backoff?: Exponential (Recommended)\nHow many tries?: seven, then put the event into the dead letter table and tell the owner of the endpoint',
    }),
  },
};

export const Sending: Story = { args: { pair: pairOf(null) } };

export const Refused: Story = {
  args: {
    pair: pairOf({
      status: 'refused',
      code: 'ASK_FIRST',
      reason: 'This cannot be taken back, so the user confirms it first.',
    }),
  },
};
