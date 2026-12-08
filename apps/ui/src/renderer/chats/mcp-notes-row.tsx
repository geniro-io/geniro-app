import { TriangleAlert } from 'lucide-react';

import { Row } from '../components/ui/row';
import { ChatLink } from './browser/chat-link';

/**
 * The daemon's line about the Geniro MCP servers left out of a turn, or kept
 * beside the CLI's own copy, as a compact service row with the way to their
 * setting. The text wraps: a row names every server with its reason. The link
 * takes a line of its own under the text: the jump-to-latest control is centred
 * over the transcript's bottom edge and would cover a link at the end of the
 * sentence.
 */
export function McpNotesRow({
  message,
}: {
  message: string;
}): React.JSX.Element {
  return (
    <Row
      data-slot="mcp-notes-row"
      className="min-h-[24px] items-start text-[12.5px] leading-[18px] text-muted-foreground">
      <span className="flex h-[18px] shrink-0 items-center text-hint [&_svg]:size-[14px]">
        <TriangleAlert aria-hidden="true" className="text-warning" />
      </span>
      <span className="min-w-0 flex-1 break-words">
        {message}
        <ChatLink
          href="#/settings/mcp"
          className="block w-fit whitespace-nowrap text-primary underline underline-offset-2">
          Open MCP servers
        </ChatLink>
      </span>
    </Row>
  );
}
