import { Injectable, Logger } from '@nestjs/common';

import type {
  AddTodoAnswer,
  AddTodoInput,
  AnswerQuestionAnswer,
  AnswerQuestionInput,
  ArchiveThreadsAnswer,
  ArchiveThreadsInput,
  CloseTodoAnswer,
  CloseTodoInput,
  CommandCenterOps,
  NoteThreadAnswer,
  NoteThreadInput,
  ReadCommandCenterAnswer,
  RestoreThreadsAnswer,
  RestoreThreadsInput,
  RosterThreadResolution,
  StartThreadAnswer,
  StartThreadInput,
  TellThreadsAnswer,
  TellThreadsInput,
} from '../chat.types';

const UNAVAILABLE = 'The command center is not available.';

/**
 * The rendezvous behind the manager's tools. The MCP host may not import the
 * command-center module (it imports the tasks module, which the host may not
 * reach), so that module INSTALLS its operations here at boot, on
 * `TaskBoardBroker`'s terms: one handler for the whole daemon, since the
 * roster and the board are durable state.
 */
@Injectable()
export class CommandCenterOpsBroker {
  private readonly logger = new Logger(CommandCenterOpsBroker.name);
  private handler: CommandCenterOps | null = null;

  /** Install the operations; the disposer removes only this install. */
  install(handler: CommandCenterOps): () => void {
    this.handler = handler;
    return () => {
      if (this.handler === handler) {
        this.handler = null;
      }
    };
  }

  tell(
    managerRunId: string,
    input: TellThreadsInput,
  ): Promise<TellThreadsAnswer | { error: string }> {
    return this.guarded('tell_threads', managerRunId, (ops) =>
      ops.tell(managerRunId, input),
    );
  }

  note(
    managerRunId: string,
    input: NoteThreadInput,
  ): Promise<NoteThreadAnswer | { error: string }> {
    return this.guarded('note_thread', managerRunId, (ops) =>
      ops.note(managerRunId, input),
    );
  }

  start(
    managerRunId: string,
    input: StartThreadInput,
  ): Promise<StartThreadAnswer | { error: string }> {
    return this.guarded('start_thread', managerRunId, (ops) =>
      ops.start(managerRunId, input),
    );
  }

  archive(
    managerRunId: string,
    input: ArchiveThreadsInput,
  ): Promise<ArchiveThreadsAnswer | { error: string }> {
    return this.guarded('archive_threads', managerRunId, (ops) =>
      ops.archive(managerRunId, input),
    );
  }

  restore(
    managerRunId: string,
    input: RestoreThreadsInput,
  ): Promise<RestoreThreadsAnswer | { error: string }> {
    return this.guarded('restore_threads', managerRunId, (ops) =>
      ops.restore(managerRunId, input),
    );
  }

  read(
    managerRunId: string,
  ): Promise<ReadCommandCenterAnswer | { error: string }> {
    return this.guarded('read_command_center', managerRunId, (ops) =>
      ops.read(managerRunId),
    );
  }

  addTodo(
    managerRunId: string,
    input: AddTodoInput,
  ): Promise<AddTodoAnswer | { error: string }> {
    return this.guarded('add_todo', managerRunId, (ops) =>
      ops.addTodo(managerRunId, input),
    );
  }

  closeTodo(
    managerRunId: string,
    input: CloseTodoInput,
  ): Promise<CloseTodoAnswer | { error: string }> {
    return this.guarded('close_todo', managerRunId, (ops) =>
      ops.closeTodo(managerRunId, input),
    );
  }

  answerQuestion(
    managerRunId: string,
    input: AnswerQuestionInput,
  ): Promise<AnswerQuestionAnswer | { error: string }> {
    return this.guarded('answer_question', managerRunId, (ops) =>
      ops.answerQuestion(managerRunId, input),
    );
  }

  resolveThread(
    managerRunId: string,
    name: string,
  ): Promise<RosterThreadResolution | { error: string }> {
    return this.guarded('resolve_thread', managerRunId, (ops) =>
      ops.resolveThread(managerRunId, name),
    );
  }

  private async guarded<T>(
    tool: string,
    managerRunId: string,
    call: (ops: CommandCenterOps) => Promise<T>,
  ): Promise<T | { error: string }> {
    if (this.handler === null) {
      return { error: UNAVAILABLE };
    }
    try {
      return await call(this.handler);
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      this.logger.warn(`${tool} failed for run ${managerRunId}: ${reason}`);
      return { error: `The command center could not answer: ${reason}` };
    }
  }
}
