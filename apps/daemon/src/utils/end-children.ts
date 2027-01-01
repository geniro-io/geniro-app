import type { AgentSessionRegistry } from '../v1/agents/services/agent-session.registry';
import type { ProcessRegistry } from '../v1/agents/services/process-registry';
import type { EmbeddingProcessService } from '../v1/embeddings/services/embedding-process.service';
import type { McpServerProcesses } from '../v1/mcp-registry/services/mcp-server-processes.service';
import type { SpeechProcessService } from '../v1/speech/services/speech-process.service';

/** Everything that keeps a child process alive beside the daemon. */
export interface DaemonChildren {
  processes: ProcessRegistry;
  sessions: AgentSessionRegistry;
  embeddings?: EmbeddingProcessService;
  mcpServers?: McpServerProcesses;
  speech?: SpeechProcessService;
}

/**
 * Drains every in-flight turn and ends every kept process. What marks this
 * daemon as running goes only after it: a second daemon let in earlier would
 * start beside this one's agents.
 */
export async function endChildren({
  processes,
  sessions,
  embeddings,
  mcpServers,
  speech,
}: DaemonChildren): Promise<void> {
  // Started, closed, THEN awaited: closing the kept processes in the same
  // tick the drain starts is what keeps a graceful quit from waiting out the
  // whole drain window, and keeps the close listeners suppressed.
  const drained = processes.drain();
  const ended = sessions.closeAll();
  embeddings?.closeAll();
  mcpServers?.closeAll();
  speech?.closeAll();
  await Promise.all([drained, ended]);
}
