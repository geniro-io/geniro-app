import { type AgentTaskRow } from '../chats/task-payload';

export const agentTaskRow = (id: string): AgentTaskRow => ({
  id,
  title: `task ${id}`,
  status: 'pending',
  activeForm: null,
});
