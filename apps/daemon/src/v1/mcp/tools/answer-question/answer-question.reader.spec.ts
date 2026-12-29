import { describe, expect, it, vi } from 'vitest';

import {
  type AnswerQuestionAnswer,
  type CommandCenterOps,
  HOST_ANSWER_QUESTION_TOOL,
} from '../../../agents/chat.types';
import { CommandCenterBroker } from '../../../agents/services/command-center.broker';
import { CommandCenterOpsBroker } from '../../../agents/services/command-center-ops.broker';
import type { McpCallContext, McpListContext } from '../../mcp.types';
import {
  answerQuestionResultText,
  readAnswerQuestionArgs,
} from './answer-question.reader';
import { AnswerQuestionTool } from './answer-question.tool';

const LISTING: McpListContext = {
  runId: 'manager-1',
  memberId: 'agent',
  conversationId: null,
};
const CONTEXT = {
  ...LISTING,
  caller: 'agent',
  requestId: 1,
} as McpCallContext;
const ARGS = {
  thread: 't1',
  request: 'card-81',
  answers: [{ question: 1, choose: ['Exponential'], text: null }],
  user_words: 'take exponential',
};

function tool(
  managers: CommandCenterBroker,
  answerQuestion: CommandCenterOps['answerQuestion'],
): AnswerQuestionTool {
  const ops = new CommandCenterOpsBroker();
  ops.install({ answerQuestion } as CommandCenterOps);
  return new AnswerQuestionTool(managers, ops);
}

describe('readAnswerQuestionArgs', () => {
  it('reads an answer, its choices left out when there are none', () => {
    expect(readAnswerQuestionArgs(ARGS)).toEqual({ ok: true, query: ARGS });
    expect(
      readAnswerQuestionArgs({
        ...ARGS,
        answers: [{ question: 1, text: 'x' }],
      }),
    ).toMatchObject({ query: { answers: [{ choose: [], text: 'x' }] } });
  });

  it("refuses a call without the user's words, without an answer or with an unknown key", () => {
    for (const over of [
      { user_words: '  ' },
      { answers: [] },
      { force: true },
    ]) {
      expect(readAnswerQuestionArgs({ ...ARGS, ...over }).ok).toBe(false);
    }
  });
});

describe('answerQuestionResultText', () => {
  it('opens with the answer as one line of JSON whatever is said after it', () => {
    const answers: AnswerQuestionAnswer[] = [
      {
        status: 'answered',
        thread: 't1',
        runId: 'run-1',
        title: 'Webhooks',
        answer: 'Exponential',
        delivered: false,
      },
      { status: 'refused', code: 'ASK_FIRST', reason: 'ask' },
      { status: 'unresolved', code: 'THREAD_NOT_FOUND', candidates: [] },
    ];
    for (const answer of answers) {
      expect(
        JSON.parse(answerQuestionResultText(answer).split('\n')[0]!),
      ).toEqual(answer);
    }
  });
});

describe('AnswerQuestionTool', () => {
  it('is listed only to a turn the command center has a sink for', () => {
    const unused = () => Promise.reject(new Error('unused'));
    const managers = new CommandCenterBroker();
    expect(tool(managers, unused).list(LISTING)).toEqual([]);

    managers.register('manager-1', 'agent', { managerRunId: 'manager-1' });

    expect(
      tool(managers, unused)
        .list(LISTING)
        .map((listed) => listed.name),
    ).toEqual([HOST_ANSWER_QUESTION_TOOL]);
  });

  it('answers a refusal of the operations as an error, and never reaches them with bad arguments', async () => {
    const answerQuestion = vi.fn(() =>
      Promise.reject(new Error('not the manager')),
    );
    const refusing = tool(new CommandCenterBroker(), answerQuestion);

    const refused = await refusing.call(
      HOST_ANSWER_QUESTION_TOOL,
      ARGS,
      CONTEXT,
    );
    const malformed = await refusing.call(
      HOST_ANSWER_QUESTION_TOOL,
      {},
      CONTEXT,
    );

    expect(refused.isError).toBe(true);
    expect(malformed.isError).toBe(true);
    expect(answerQuestion).toHaveBeenCalledTimes(1);
  });
});
