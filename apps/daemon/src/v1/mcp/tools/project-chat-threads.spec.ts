import { expect, it } from 'vitest';

import { CommandCenterBroker } from '../../agents/services/command-center.broker';
import { CommandCenterOpsBroker } from '../../agents/services/command-center-ops.broker';
import { AddTodoTool } from './add-todo/add-todo.tool';
import { AnswerQuestionTool } from './answer-question/answer-question.tool';
import { ArchiveThreadsTool } from './archive-threads/archive-threads.tool';
import { CloseTodoTool } from './close-todo/close-todo.tool';
import { NoteThreadTool } from './note-thread/note-thread.tool';
import { ReadCommandCenterTool } from './read-command-center/read-command-center.tool';
import { RestoreThreadsTool } from './restore-threads/restore-threads.tool';
import { StartThreadTool } from './start-thread/start-thread.tool';
import { TellThreadsTool } from './tell-threads/tell-threads.tool';

const TOOLS = [
  TellThreadsTool,
  NoteThreadTool,
  StartThreadTool,
  ArchiveThreadsTool,
  RestoreThreadsTool,
  ReadCommandCenterTool,
  AddTodoTool,
  CloseTodoTool,
  AnswerQuestionTool,
];

it("offers a project's own chat only the tools that read, message, start and answer its threads, with no watch", () => {
  const managers = new CommandCenterBroker();
  managers.register('chat', 'agent', {
    managerRunId: 'chat',
    projectId: 'web',
  });

  const listed = TOOLS.flatMap((toolClass) =>
    new toolClass(managers, new CommandCenterOpsBroker()).list({
      runId: 'chat',
      memberId: 'agent',
      conversationId: null,
    }),
  );

  expect(listed.map(({ name }) => name)).toEqual([
    'tell_threads',
    'start_thread',
    'read_command_center',
    'answer_question',
  ]);
  for (const { inputSchema } of listed) {
    expect(inputSchema).not.toHaveProperty('properties.watch');
  }
});
