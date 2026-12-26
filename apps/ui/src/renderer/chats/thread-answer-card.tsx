import { ArrowUpRight, Check } from 'lucide-react';
import { useContext } from 'react';

import { ReceiptRow } from '../components/transcript-card';
import { Spinner } from '../components/ui/spinner';
import { cn } from '../components/ui/utils';
import { useTurnOver } from './live-row';
import { filedAnswer } from './thread-start-payload';
import { ThreadOpenContext } from './thread-title';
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
            ? 'No such thread'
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
  const open = useContext(ThreadOpenContext);
  const { state, runId, thread, words, delivered } = readThreadAnswer(pair);
  if (state === 'refused' || (state === 'sending' && over)) {
    return (
      <ReceiptRow
        outcome="no"
        verb="Not answered"
        detail={[thread, words].filter((part) => part !== null).join(' · ')}
      />
    );
  }
  const row = (
    <>
      <span className="flex size-[16px] shrink-0 items-center justify-center text-success">
        {state === 'sending' ? (
          <Spinner />
        ) : (
          <Check aria-hidden="true" className="size-[16px]" />
        )}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-[2px]">
        <span
          title={words ?? undefined}
          className="line-clamp-2 min-w-0 text-[13px] font-semibold break-words text-foreground">
          {state === 'sending'
            ? 'Answering for you'
            : `Answered for you${words === null ? '' : `: ${words}`}`}
        </span>
        {thread === null ? null : (
          <span className="min-w-0 truncate text-[12px] text-muted-foreground">
            {state === 'answered' && !delivered
              ? `${thread} · reaches it when its turn allows`
              : thread}
          </span>
        )}
      </span>
    </>
  );
  const box =
    'flex w-full min-w-0 items-center gap-[12px] rounded-card border border-border bg-card px-[14px] py-[10px] text-left';
  return open === null || runId === null ? (
    <div data-slot="thread-answer-card" className={box}>
      {row}
    </div>
  ) : (
    <button
      type="button"
      data-slot="thread-answer-card"
      onClick={() => open(runId)}
      className={cn(
        box,
        'cursor-pointer transition-colors is-hover:bg-accent focus-outline',
      )}>
      {row}
      <ArrowUpRight
        aria-hidden="true"
        className="size-[14px] shrink-0 text-muted-foreground"
      />
    </button>
  );
}
