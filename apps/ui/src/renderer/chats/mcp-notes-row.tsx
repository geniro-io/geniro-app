import { TriangleAlert } from 'lucide-react';

import { ChatLink } from './browser/chat-link';

/** Whether a system row is the note a turn writes when a Geniro MCP server could not take part in it. */
export function isMcpNotesRow(payload: unknown): boolean {
  if (payload === null || typeof payload !== 'object') {
    return false;
  }
  const notes = (payload as Record<string, unknown>).mcpNotes;
  return Array.isArray(notes) && notes.length > 0;
}

/** The daemon's sentence about a Geniro MCP server left out of a turn, or kept beside the CLI's own copy, with the way to its setting. */
export function McpNotesRow({
  message,
}: {
  message: string;
}): React.JSX.Element {
  return (
    <p
      data-slot="mcp-notes-row"
      className="m-0 rounded-lg border border-warning/30 bg-warning/10 px-2.5 py-1.5 text-[12px] leading-[18px] text-warning">
      <TriangleAlert
        aria-hidden="true"
        className="mr-1 inline size-[12px] align-[-1px]"
      />
      {message}{' '}
      <ChatLink
        href="#/settings/mcp"
        className="whitespace-nowrap text-primary underline underline-offset-2">
        Open MCP servers
      </ChatLink>
    </p>
  );
}
