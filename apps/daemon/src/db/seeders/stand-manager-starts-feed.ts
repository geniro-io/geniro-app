import {
  HOST_EXECUTE_TOOL,
  HOST_QUESTION_TOOL,
  HOST_START_THREAD_TOOL,
  HOST_THREAD_QUESTION_CARD,
  HOST_THREAD_STARTS_CARD,
  type HostQuestion,
  type StartRunsAs,
  type ThreadDoneRow,
  type ThreadQuestionCardInput,
  type ThreadStartsCardInput,
} from '../../v1/agents/chat.types';
import {
  HOST_MCP_SERVER_NAME,
  hostCardQuestions,
  hostQuestionCardInput,
} from '../../v1/agents/utils/host-question';
import { mcpToolName } from '../../v1/agents/utils/mcp-tool-name';
import { scriptRowId } from '../../v1/agents/utils/script-row-id';
import { startThreadResultText } from '../../v1/mcp/tools/start-thread/start-thread.reader';
import { reply, say, type SeedItem, turnComplete } from './ui-fixtures.seeder';

const ROW_SECONDS = 5;

/** One start_thread call as the manager made it: the row it asks for and the answer it got. */
export interface StartCall {
  groupId: string;
  startId: string;
  runsAs: StartRunsAs;
  input: Record<string, unknown>;
}

/** The manager chat's rows, oldest first, each a few seconds after the one before. */
export class ManagerFeed {
  readonly items: SeedItem[] = [];
  private secondsAgo = Number.POSITIVE_INFINITY;
  private calls = 0;

  /** Jumps forward to `minutesAgo`; rows never go back in time. */
  at(minutesAgo: number): void {
    this.secondsAgo = Math.min(this.secondsAgo, minutesAgo * 60);
  }

  /** The row's seq, which the chat writer numbers from one. */
  add(item: SeedItem): number {
    this.items.push({ ...item, secondsAgo: Math.max(this.secondsAgo, 1) });
    this.secondsAgo -= ROW_SECONDS;
    return this.items.length;
  }

  asks(text: string): number {
    return this.add(say(text));
  }

  answers(text: string): void {
    this.add(reply(text));
    this.add(turnComplete());
  }

  startThread(call: StartCall): void {
    this.calls += 1;
    this.toolPair(
      `stand-mstarts-call-${this.calls}`,
      mcpToolName(HOST_MCP_SERVER_NAME, HOST_START_THREAD_TOOL),
      call.input,
      answerOf(call),
    );
  }

  /** The same calls made by one `execute` script, each row under the script's. */
  startThreadsFromScript(calls: readonly StartCall[]): void {
    this.calls += 1;
    const id = `stand-mstarts-call-${this.calls}`;
    const name = mcpToolName(HOST_MCP_SERVER_NAME, HOST_EXECUTE_TOOL);
    this.add({
      kind: 'tool_call',
      payload: {
        id,
        name,
        input: {
          description: 'Ask for both checks at once',
          code: [
            ...calls.map(
              ({ input }) =>
                `await geniro.start_thread(${JSON.stringify(input)});`,
            ),
            "return 'asked';",
          ].join('\n'),
        },
      },
    });
    calls.forEach((call, index) => {
      this.toolPair(
        scriptRowId(id, index),
        mcpToolName(HOST_MCP_SERVER_NAME, HOST_START_THREAD_TOOL),
        call.input,
        answerOf(call),
        id,
      );
    });
    this.add({
      kind: 'tool_result',
      payload: {
        id,
        name,
        result: JSON.stringify({
          result: 'asked',
          logs: [],
          calls: calls.length,
        }),
        isError: false,
      },
    });
  }

  /** The one Start card of a group, with the user's Start unless it still stands. */
  startCard(
    cardId: string,
    input: ThreadStartsCardInput,
    answered: boolean,
  ): void {
    this.add({
      kind: 'approval_request',
      payload: { id: cardId, toolName: HOST_THREAD_STARTS_CARD, input },
    });
    if (answered) {
      this.add({
        kind: 'approval_verdict',
        payload: { id: cardId, allow: true },
      });
    }
  }

  /** A thread's open question, as the command center relays it here. */
  relayedQuestion(
    cardId: string,
    target: {
      threadRunId: string;
      threadRequestId: string;
      handle: string;
      threadTitle: string;
      questions: HostQuestion[];
    },
  ): void {
    const { questions, ...ids } = target;
    const input: ThreadQuestionCardInput = {
      ...ids,
      toolName: HOST_QUESTION_TOOL,
      input: hostQuestionCardInput(null, questions),
      questions: hostCardQuestions(questions),
    };
    this.add({
      kind: 'approval_request',
      payload: { id: cardId, toolName: HOST_THREAD_QUESTION_CARD, input },
    });
  }

  /** A thread's Done or failed row, or one row for several threads at once. */
  threadDone(message: string, threadDone: ThreadDoneRow[]): void {
    this.add({
      kind: 'system',
      payload: { severity: 'info', message, woke: false, threadDone },
    });
  }

  /** The turn the manager is woken for once every thread of a group is back. */
  reports(groupId: string, count: number, conclusion: string): number {
    const seq = this.add({
      kind: 'system',
      payload: {
        severity: 'info',
        message: `All ${count} chats are back`,
        woke: true,
        startGroups: [groupId],
      },
    });
    this.answers(conclusion);
    return seq;
  }

  private toolPair(
    id: string,
    name: string,
    input: unknown,
    result: string,
    parentCallId?: string,
  ): void {
    const parent = parentCallId === undefined ? {} : { parentCallId };
    this.add({ kind: 'tool_call', payload: { id, name, input, ...parent } });
    this.add({
      kind: 'tool_result',
      payload: { id, name, result, isError: false, ...parent },
    });
  }
}

function answerOf({ startId, groupId, runsAs }: StartCall): string {
  return startThreadResultText({
    status: 'asked',
    startId,
    groupId,
    runsAs,
  });
}
