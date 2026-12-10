import { TriangleAlert } from 'lucide-react';

import { Row } from '../components/ui/row';
import { cn } from '../components/ui/utils';
import { formatRoute } from '../routing';
import { ChatLink } from './browser/chat-link';
import type { McpNotesPlaces } from './system-payload';

const LINK_CLASS =
  'block w-fit whitespace-nowrap rounded-sm text-primary underline decoration-primary/40 underline-offset-2 transition-colors is-hover:decoration-primary focus-outline';

/**
 * The daemon's line about the Geniro MCP servers left out of a turn, or kept
 * beside the CLI's own copy, as a compact service row. The text wraps: a row
 * names every server with its reason. Each link takes a line of its own under
 * the text: the jump-to-latest control is centred over the transcript's bottom
 * edge and would cover a link at the end of the sentence. A project's own
 * server links to that project's Settings tab; a global one to Settings → MCP
 * servers.
 */
export function McpNotesRow({
  message,
  places,
}: {
  message: string;
  places: McpNotesPlaces;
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
        {places.projects.map((project) => {
          const label = `Open ${project.name} MCP servers`;
          return (
            <ChatLink
              key={project.id}
              href={formatRoute({
                view: 'projects',
                projectId: project.id,
                tab: 'settings',
              })}
              title={label}
              className={cn(LINK_CLASS, 'max-w-full truncate')}>
              {label}
            </ChatLink>
          );
        })}
        {places.global ? (
          <ChatLink href="#/settings/mcp" className={LINK_CLASS}>
            Open MCP servers
          </ChatLink>
        ) : null}
      </span>
    </Row>
  );
}
