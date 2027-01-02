import { type CommandCenterOps } from '../../../agents/chat.types';
import { CommandCenterOpsBroker } from '../../../agents/services/command-center-ops.broker';

export function commandCenterOps(
  overrides: Partial<CommandCenterOps> = {},
): CommandCenterOpsBroker {
  const broker = new CommandCenterOpsBroker();
  const unused = () => Promise.reject(new Error('unused'));
  broker.install({
    tell: unused,
    note: unused,
    start: unused,
    archive: unused,
    restore: unused,
    read: unused,
    addTodo: unused,
    closeTodo: unused,
    answerQuestion: unused,
    resolveThread: unused,
    ...overrides,
  });
  return broker;
}
