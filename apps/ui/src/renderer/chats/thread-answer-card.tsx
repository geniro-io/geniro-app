import { ReceiptRow } from '../components/transcript-card';
import { useTurnOver } from './live-row';
import { ThreadReceipt } from './thread-receipt';
import { filedAnswer } from './thread-start-payload';
import { useGoToThread } from './thread-title';
import {
  recordOf,
  refusalReason,
  resultTextOf,
  textArg,
  toolCallArgsOf,
} from './tool-result-text';
import type { ToolPair } from './transcript-groups';

export interface ThreadAnswer {
  state: 'sending' | 'answered' | 'refused';
  runId: string | null;
  /** The thread that asked; its handle until the answer names it. */
  thread: string | null;
  /** What was answered, or why nothing was sent. */
  words: string | null;
  /** Whether the thread's agent already has it. */
  delivered: boolean;
}

/**
 * What an `answer_question` call and its result say.
 *
 * TWIN PARSER: `AnswerQuestionAnswer` in
 * `apps/daemon/src/v1/agents/chat.types.ts`, worded by
 * `answerQuestionResultText` — the first line of the result is its JSON.
 */
export function readThreadAnswer(pair: ToolPair): ThreadAnswer {
  const asked = textArg(toolCallArgsOf(pair.call.payload) ?? {}, 'thread');
  const none = { runId: null, thread: asked, delivered: false };
  if (pair.result === null) {
    return { ...none, state: 'sending', words: null };
  }
  const payload = recordOf(pair.result.payload);
  const text = resultTextOf(payload?.result)?.trim() ?? '';
  const answer = payload?.isError === true ? null : filedAnswer(text);
  if (answer?.status !== 'answered') {
    return {
      ...none,
      state: 'refused',
      words:
        answer === null
          ? text === ''
            ? null
            : refusalReason(text)
          : answer.status === 'unresolved'
            ? 'No such chat'
            : textArg(answer, 'reason'),
    };
  }
  return {
    state: 'answered',
    runId: textArg(answer, 'runId'),
    thread: textArg(answer, 'title') ?? asked,
    words: textArg(answer, 'answer'),
    delivered: answer.delivered === true,
  };
}

/** A thread's question the manager answered with the user's words, opening that thread. */
export function ThreadAnswerCard({
  pair,
  closed = false,
}: {
  pair: ToolPair;
  /** A turn ended after the call was made. */
  closed?: boolean;
}): React.JSX.Element {
  const over = useTurnOver(closed);
  const { state, runId, thread, words, delivered } = readThreadAnswer(pair);
  const goTo = useGoToThread(runId);
  if (state === 'refused' || (state === 'sending' && over)) {
    return (
      <ReceiptRow
        outcome="no"
        verb="Not answered"
        detail={[thread, words].filter((part) => part !== null).join(' · ')}
      />
    );
  }
  const sending = state === 'sending';
  return (
    <div
      data-slot="thread-answer-card"
      data-state={state}
      className="w-full min-w-0">
      <ThreadReceipt
        outcome={sending ? 'sending' : 'yes'}
        verb={sending ? 'Answering for you' : 'Answered for you'}
        name={thread ?? 'Another chat'}
        line={words ?? ''}
        at={(pair.result ?? pair.call).createdAt}
        note={
          sending || delivered
            ? null
            : { text: 'Reaches the chat when its turn allows.', lost: false }
        }
        onOpenChat={goTo}
      />
    </div>
  );
}
